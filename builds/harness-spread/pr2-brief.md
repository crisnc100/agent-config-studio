# PR 2 brief: ~/.gemini allow list, and the two deferred PR 1 fixes (x1, x2)

You are the builder. Worktree: this folder, branch harness-spread-2 (off main dd6c926, where PR #145 made
agy a built-in harness and ~/.gemini an editable root). Read builds/harness-spread/plan.md and
builds/harness-spread/advisor-brief.md first. Commit at the end with the exact command below. Never push,
open a PR, run a review or call another model. Agy skills install is NOT this PR (it moves to the next one).

## DONE MEANS
1. **Allow list for ~/.gemini (finding s2, LOW 7/100: other Google tools keep oauth_creds.json, .env,
   settings.json, mcp-oauth-tokens.json, google_accounts.json and antigravity/ in ~/.gemini, and ACS serves
   them).** Inside ~/.gemini, `isDenied()` in lib/paths.js refuses every path except:
   - the allow entries: `GEMINI.md` and `config/skills.json`;
   - proper ancestors of an allow entry (`~/.gemini` itself and `~/.gemini/config`), because `resolveSafe`
     runs isDenied over every prefix of the trail (lib/paths.js:311) and lib/harnesses.js:45 resolves the
     home itself. Without this, GEMINI.md returns 403.
   It matches three spellings of the folder: under HOME as typed, under `realHome()`, and under
   `~/.gemini`'s own real location (a home linked into a dotfiles repo is supported, lib/roots.js:95-99).
   Resolve that third spelling fresh on every call; do not cache it (lib/roots.js:119-120 is the house rule).
   Compare the part below ~/.gemini lowercased. It is additive: DENY_EXACT, DENY_SEGMENTS and credentialIds
   still apply inside allowed paths. One constant for this one root; no generic per-root table, and
   ~/.codex and ~/.cursor are unchanged.
2. **x2, LOW 5/100: single delete misses a symlinked private file.** `walkFiles` (lib/mutate.js:539-550)
   keeps only `isFile()` entries, so a symlinked `mcp_config.json` is never checked by `assertDeletable`.
   Every entry, of any type (symlinks and folders included), is judged by name with isDenied/isCredential
   before the type filter, without following symlinked folders. With the allow list, deleting
   `~/.gemini/config` is then refused if it holds any entry other than skills.json.
3. **x1, MEDIUM 14/100: the size limit misses a link whose target differs only in letter case.** In
   `limitHarnessFor` (lib/harnesses.js, the `resolved !== real` comparison near line 69, fed by `realFile`
   at lib/packs-files.js:24, which keeps the typed case), match a destination to a harness file by
   dev:ino when both exist, and by native realpath otherwise. Do not change `realFile` itself; about ten
   pack comparisons depend on it.
4. A custom CLI whose home is ~/.gemini and whose file is anything but an allowed name (for example
   `settings.json`) cannot be registered (lib/harnesses.js:42-53, 105-106 validate it today).
5. Behaviour change, stated in packs/README.md or the README where ~/.gemini is described: ACS no longer
   opens ~/.gemini/config/rules/*, config/hooks.json, config/config.json or anything else outside the allow
   list.

Suggestions, not requirements: a `GEMINI_ALLOW` constant and a small `geminiRel(abs)` helper that returns
the lowercased path below ~/.gemini for any of the three spellings, or null. Say so before building if you
see a problem with them.

## READ FIRST
- lib/paths.js (isDenied, DENY_*, credentialIds, resolveSafe ~311, realHome, realpathNearest).
- lib/roots.js:64, 95-120; lib/harnesses.js (limitHarnessFor, validate); lib/mutate.js (assertDeletable,
  walkFiles); lib/packs-files.js:24 (realFile).
- builds/harness-spread/advisor-brief.md: the advisor (Fable) consult behind this design; its verdict is
  summarised in DONE MEANS.
- Packs do not pass through isDenied (lib/packs.js:32 imports only readUserText). Leave pack writes alone.
- The gate's own test list is tests/SUITE; a new test file needs a line there or suite-coverage fails.
- Route tests listen on 127.0.0.1.

## OWNS
lib/paths.js, lib/harnesses.js, lib/mutate.js, README.md, packs/README.md, and tests: new cases in
tests/real-home-roots.mjs, tests/single-delete.mjs, tests/harness-registry.mjs, tests/model-guide.mjs,
tests/packs-install.mjs, tests/packs-update.mjs, a new tests/gemini-allow.mjs, and tests/SUITE.

## MUST NOT TOUCH
lib/packs.js, lib/packs-files.js, lib/roots.js, server.js, public/, the review gate (packs/review-gate/),
agent-guard and ask-model. No existing assertion changes; if one must, STOP.

## Tests to add
- tests/gemini-allow.mjs, a table test: allowed, denied and ancestor paths under plain HOME, a symlinked
  HOME, ~/.gemini itself a symlink, and upper-case spellings. Denied must include oauth_creds.json, .env,
  settings.json, antigravity/x, config/config.json, config/hooks.json, config/rules/a.md, and
  CONFIG/new.json; allowed must include GEMINI.md, gemini.md, config/skills.json; ancestors ~/.gemini and
  ~/.gemini/config.
- GET /api/file on ~/.gemini/config/config.json returns 403; on ~/.gemini/GEMINI.md returns 200.
- Single delete of ~/.gemini/config is refused with only config.json present, and with a symlinked
  mcp_config.json; the files stay in place.
- x1: a pack install through Codex is refused when GEMINI.md links to `~/.codex/agents.md` while the file
  is named AGENTS.md (case-insensitive disk; skip with a printed reason on a case-sensitive one).
- A custom CLI registration with home ~/.gemini and file settings.json is refused.

## CHECKS (foreground; report each command, exit status and its result lines)
- `node tests/gemini-allow.mjs`
- `node tests/real-home-roots.mjs`
- `node tests/single-delete.mjs`
- `node tests/batch-delete.mjs`
- `node tests/harness-registry.mjs`
- `node tests/model-guide.mjs`
- `node tests/model-guide-routes.mjs`
- `node tests/packs-install.mjs`
- `node tests/packs-update.mjs`
- `node tests/readme.mjs`
- `node tests/guards.mjs`
- `node tests/suite-coverage.mjs`

Commit with exactly:
- `git add lib tests README.md packs/README.md`
- `git commit -m "~/.gemini opens only GEMINI.md and skills.json, and two PR 1 gaps close"`

## STOP and come back, without building around it
- An outcome conflicts with an existing test, or an existing assertion must change.
- An edit is needed outside OWNS.
- New decision logic beyond the rules above.
- A check fails for a reason you cannot fix inside OWNS.

## The sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every
other path that reaches the same data or state (other entry points, early returns, feature switches, other
callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the
reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the
list in your report.
