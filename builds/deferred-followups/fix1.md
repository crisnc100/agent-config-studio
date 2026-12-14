# Deferred follow-ups, fix round 1

Same worktree and branch (`deferred-followups`, at fac9241). Your sandbox can't write git's index, so don't commit. Add a "Fix round 1" section to `builds/deferred-followups/commits.md`: one commit per finding (code, then any tests), each with its exact file list and message. Never push. Never run reviews or other models.

## DONE MEANS
Review 2026-12-14-20-05-28-102b57 (Astra) found two MEDIUM issues in this branch:

1. **f1 MEDIUM (likelihood 2/10 × impact 7/10)**, `lib/audit.js:1046`: "A project instruction file can lose managed-block protection when its symlink target was inventoried as a non-Markdown skill file first. The duplicate-path branch increments aliases without setting instruction to true. The new applyFixes call then trusts that false flag and permits edits inside the agreement or guide that previously returned 409."
   **Goal:** a file reached by any instruction alias counts as an instruction file for the managed-block rule, in both scan and fix, whatever order the inventory found its paths in. Inside the guide or agreement of such a file, fixes are refused as they were before this branch. Add a regression test with an instruction alias whose target was first listed as a skill file.
2. **f2 MEDIUM (likelihood 3/10 × impact 4/10)**, `tests/guide-moved.mjs:209`: "The new destination-count check masks a regression in the existing full-GitHub-URL assertion. Replacing Troubleshooting with its relative URL now produces a missing-destination error even if the full-URL enforcement is deleted."
   **Goal:** the full-URL check and the exactly-once check each fail on their own. Count destinations by target (file#anchor), whether the URL is full or relative, so that a relative Learn more link fails only on the full-URL assertion. Prove it: with the full-URL enforcement removed in memory, a relative Learn more link must still fail a test, and with the count check removed, a missing link must still fail one.

Filed, not for this round: f3 (link text that does not render) and f4 (the diff fallback above 4,000,000 line pairs).

## OWNS
`lib/audit.js`, `tests/audit.mjs`, `tests/guide-moved.mjs`, `builds/deferred-followups/`.
## MUST NOT TOUCH
Everything else. Never weaken an assertion.
## CHECKS
Run in the foreground; report the command, exit status and passed/failed line:
`node tests/audit.mjs`, `node tests/audit-worktrees.mjs`, `node tests/guide-moved.mjs`, `node tests/readme.mjs`, `node tests/spread.mjs`. (`audit-routes` fails in your sandbox with EMFILE; the orchestrator runs it.)
## STOP
If a goal needs an edit outside OWNS or conflicts with an existing assertion, stop before editing, and say which and what you recommend.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
