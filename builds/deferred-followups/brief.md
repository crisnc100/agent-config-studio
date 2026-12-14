# Deferred follow-ups from #155 and #156

You are the builder. Work only inside this worktree (branch `deferred-followups`, off main c11ea69). Don't read outside it, and never read or write under `.git/`. Commit with `git commit -F .commit-msg.txt`; the file is already ignored. Delete it after your last commit, because `tests/no-personal-paths.mjs` scans untracked files. Never push or open a PR. Never run reviews or other models.

## DONE MEANS

Four deferred review findings get fixed.

1. **#155 f1, LOW 9/100 (likelihood 3/10 × impact 3/10)**, now `docs/guide.md:1093`: "says Cursor reads Claude's file directly; it gets it through the Cursor pack's session hook."
   **Goal:** the guide says Grok reads Claude's file directly, and Cursor gets the agreement through the Cursor pack's session-start hook, so Cursor has it only when that pack is installed. Check the wording against the Cursor pack's code under `packs/` before writing it.
2. **#155 f2, LOW 7/100 (7/10 × 1/10)**, `docs/guide.md:1041` and `:1095`: "says proposals show the whole file; the diff collapses unchanged lines to three of context."
   **Goal:** both places describe what `public/app.js` actually renders: a before-and-after diff with unchanged lines collapsed around each change. Check the context count in the code.
3. **#155 x1, LOW 6/100 (2/10 × 3/10)**, `lib/audit.js:384-385` versus `applyFixes` at `:582-592`: "For non-Markdown skill files, analyze skips agreement detection, but applyFixes checks every file. A shell script with a comment mentioning acs:agreement and a fixable model flag on another line: the finding had a fix, but applying it returned 409."
   **Goal:** `analyze` and `applyFixes` use the same rule for which files have managed blocks (guide and agreement alike). In a non-Markdown, non-instruction file, a fix the audit offers applies. In Markdown and instruction files, both blocks stay protected exactly as today. Add a regression test for the shell-script case and keep every existing audit assertion. This corrects existing logic; it adds no new rule.
4. **#156 x1, MEDIUM 12/100 (3/10 × 4/10)**, `tests/guide-moved.mjs:166,178`: "Removing the required Linux link or replacing its destination with the Troubleshooting URL still passes. The minimum of eight links permits missing or duplicated destinations."
   **Goal:** the Learn more check names each expected destination, and requires each one present exactly once. A mutation that removes one destination, or duplicates one, must fail.

**Keeping `tests/guide-moved.mjs` true after guide edits.** Today it compares the working-tree `docs/guide.md` with `b451a70:README.md`. Items 1 and 2 edit the guide, so that comparison would fail even though the move was correct.
- Change it to compare `c11ea69:docs/guide.md` (the guide as merged in #156) with `b451a70:README.md`. That keeps the proof that the move was word for word.
- Run its link checks on the working tree, as today.
- This change to an existing assertion goes in its own tests-only commit. Its message names the assertion and what it still guards.

## READ FIRST
- The original findings' full text is quoted above. Reviews: 2026-12-14-16-56-31-74da45 and 2026-12-14-18-08-44-3f3ea9 (for #155), 2026-12-14-19-35-56-a8c7c8 (for #156).
- `tests/guide-moved.mjs` is `manual` in `tests/SUITE`, because CI's shallow checkout lacks old commits.
- The repo's gate runs each `tests/*.mjs` file on its own (the local `tests/run.mjs offline` fails on this Mac at phase1 for an unrelated sign-in reason).

## OWNS
`docs/guide.md`, `lib/audit.js`, `tests/audit.mjs`, `tests/guide-moved.mjs`, `builds/deferred-followups/`.

## MUST NOT TOUCH
README.md, `public/app.js`, `lib/spread.js`, `lib/model-guide.js`, and every other test. Never weaken an assertion.

## CHECKS
Run each in the foreground; report the command, exit status and passed/failed line:
- `node tests/audit.mjs`
- `node tests/audit-routes.mjs`
- `node tests/audit-worktrees.mjs`
- `node tests/guide-moved.mjs`
- `node tests/readme.mjs`
- `node tests/no-personal-paths.mjs`
- `node tests/spread.mjs`

## STOP
Before editing, compare these outcomes with the existing tests. If any conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS.

Commits:
1. docs, item 1 and 2;
2. code, item 3;
3. tests only, the guide-moved comparison change;
4. new tests, items 3 and 4.

Write `builds/deferred-followups/report.md` with the checks and the list below. Add it with `git add -f`.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

## If your sandbox cannot write git's index
Do not commit. Write `builds/deferred-followups/commits.md` listing the four commits, each with its exact file list and message; the orchestrator makes them.
