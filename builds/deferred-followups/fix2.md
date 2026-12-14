# Deferred follow-ups: one test weakening to undo

Same worktree and branch (`deferred-followups`). Your sandbox can't write git's index, so don't commit. Add a "Fix round 2" section to `builds/deferred-followups/commits.md` with one tests-only commit: its exact file list and its message. Never push. Never run reviews or other models.

## DONE MEANS
A cross-model check (Astra) of commit 5686ff6 found this weakening: "`tests/guide-moved.mjs:161,186-192` normalizes filesystem paths before comparison. A malformed URL ending in `docs//../docs/guide.md#model-registry` passes normalization, although browsers resolve it to nonexistent `docs/docs/guide.md`."

**Goal:**
- Learn more destinations are compared without path normalization.
- A full GitHub URL must be exactly `https://github.com/<owner>/agent-config-studio/blob/main/<path>#<anchor>`, with no `.` or `..` segments and no empty segments.
- A relative link must be a plain `docs/...` or `packs/...` path, with the same rules.
- Add mutations proving that `docs//../docs/guide.md#model-registry` and `./docs/guide.md#...` both fail.
- Keep every other assertion in the file exactly as strong as it is now. Each finding's diagnostic still names the problem.

## OWNS
`tests/guide-moved.mjs`, `builds/deferred-followups/commits.md`.
## CHECKS
`node tests/guide-moved.mjs`, `node tests/readme.mjs` (foreground; report the command, exit status and passed/failed line).
## STOP
If a goal conflicts with an existing assertion, stop before editing and say which.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

## Answer to your stop
- The anchor is optional: `<path>` or `<path>#<anchor>`. The Packs link has none.
- The mixed-duplicate assertion (`tests/guide-moved.mjs:223`) was added on this branch. Change its relative fixture to the plain `docs/guide.md#linux`, so it still proves that a full link and a relative link to the same destination count as a duplicate.
- `./docs/guide.md#...` must fail as malformed. Add that as its own mutation.
Then build.
