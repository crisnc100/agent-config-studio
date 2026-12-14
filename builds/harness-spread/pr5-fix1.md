# PR 5 fix round 1 (review 2026-12-14-03-35-54-bf86ac)

You are the builder for one fix round on branch `agy-guard-hook`, in
`/Users/cortega/Documents/Projects/personal/agent-config-studio-wt/agent-config-studio-agy-guard-hook`.
- Read `builds/harness-spread/pr5-brief.md` (the original brief; its OWNS, MUST NOT TOUCH and STOP still apply) and
  `builds/harness-spread/pr5-report.md`.
- Build files are gitignored: commit them with `git add -f`.
- Commit the code fixes in one commit and the test changes in their own commit.
- Never push, review or run other models.
- Do not run `acs packs update` or change anything under `~/.agent-config-studio` or `~/.gemini`.

## DONE MEANS (the findings, as the reviewer wrote them)
1. **f1 MEDIUM 20/100** (`packs/review-gate/runtime/hooks/gemini-hooks.mjs:32`).
   - Finding: "The active guard check rejects an unchanged hook when another program reorders its JSON object keys."
   - Goal: an entry with the same keys and values in any key order counts as active. Use `isDeepStrictEqual` from
     node:util. Array order and the exact fields still matter: an extra or changed field is still "missing".
   - Test: a reordered entry is active; an extra field, a changed timeout or a changed command is missing.
2. **f2 MEDIUM 15/100** (`tools/ask-model.mjs:322`).
   - Finding: "The build preflight accepts a configured guard whose launcher or agent-guard.mjs is missing."
   - Goal: before an agy build starts, the launcher the entry names is an executable regular file, and the
     `agent-guard.mjs` beside it is readable. Otherwise exit 4 with a message naming the missing file and the repair.
   - The repair for a recorded install whose runtime is damaged is `acs packs update review-gate --replace`. Use the
     repair that actually restores the file in each state; this also covers LOW f6. The reviewer verified that
     `planInstall` does nothing when the part is already recorded.
   - Tests: a missing launcher, a non-executable launcher and a missing `agent-guard.mjs` each refuse, and agy is never
     called.
3. **f3 MEDIUM 14/100** (`packs/review-gate/runtime/hooks/install-agent-guard.mjs:381`).
   - Finding: "Uninstalling agy alone can silently remove another harness's guard when both configurations resolve to
     the same file … the keep calculation omits agy."
   - Goal: uninstalling one harness never removes another harness's guard entry from a shared file, in either order.
   - Tests: Claude's settings and agy's hooks.json as one linked file, in both orders. Install both, uninstall agy:
     Claude's entry stays. Then the reverse.
   - Extend the existing keep rule; this is not a new mechanism. If it needs one, STOP.
4. **f5 LOW 9/100** (`install-agent-guard.mjs:293`). The Cursor repair command gains `--no-gemini`, so following it
   doesn't touch agy. Add a one-line test.
5. **Weakened test** (cross-model check, 15/100). Commit 9d1a469 dropped the `resolveSafe()` assertion for
   `config/hooks.json` in `tests/gemini-allow.mjs` (around lines 28 and 70). Restore a `resolveSafe()` assertion that
   `config/hooks.json` now resolves; it was refused before.

Filed, do not fix:
- f4 LOW 10/100: the runtime retention check misses explicit `--gemini-hooks` paths.
- s1 LOW 7/100: the launcher's agy sniff is wider than node's.

## CHECKS
Run in the foreground; report exit and counts:
- `node packs/review-gate/tests/review.guard.test.mjs`
- `node tests/packs-agy-guard.mjs`, `node tests/packs-hooks.mjs`, `node tests/packs-cursor-guard.mjs`,
  `node tests/packs-uninstall-backup.mjs`
- `node tests/ask-model-build.mjs`, `node tests/ask-model-agy.mjs`, `node tests/gemini-allow.mjs`

## STOP
The original brief's STOP rules apply. A passing existing test proves nothing about a conflict if your change is off
in it (a fallback, a missing file, a flag, a partial install); judge each test as if your change were on.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

Append a "Fix round 1" section to `builds/harness-spread/pr5-report.md` (commits, checks, sibling list). Commit it last.
