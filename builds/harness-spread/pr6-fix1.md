# PR 6 fix round 1: two review findings

Same worktree and branch as `pr6-brief.md` (`agreement-spread`, now at a9c6fdb). Your sandbox can't write git's index, so don't commit. Instead, update `builds/harness-spread/pr6-commits.md` with a section "Fix round 1" that gives the commits to make (code; tests-only if an existing test changes; new tests), each with its exact file list and message. Never push or open a PR; never run reviews or other models.

## DONE MEANS

From review 2026-12-14-16-56-31-74da45 (Fable, with Mythos on security), Cris picked two findings to fix:

- **f1** `LOW 9/100 (likelihood 3/10 × impact 3/10)`, `lib/audit.js:406`: "The audit protects only the model guide block from fixes, not the new agreement block. The audit scans ~/.codex/AGENTS.md (lib/audit.js:780), so once the agreement is installed there, every fixable finding in CLAUDE.md's text shows up a second time inside Codex's managed copy with a live fix. Accepting that fix edits the managed block: the agreement then reads 'Edited by hand' … `guideRange`/`inGuide` and `applyFixes` only consult the acs:model-guide range." Also at `lib/audit.js:579`.
  **Goal:** the audit treats the `acs:agreement` block the way it treats the guide block, in every file the audit already scans (Codex's AGENTS.md today). Don't add files to the audit's scan list; `~/.gemini/AGENTS.md` stays unscanned, so `tests/audit-real-run.mjs` stays unchanged. A finding inside it carries no `fix`, and its text points to Models → Model guide → Agreement, where the source is edited. `applyFixes` refuses a span inside it. The guide block's behavior doesn't change. Findings in the user's own text outside both blocks keep their fixes.
- **f2** `LOW 6/100 (likelihood 2/10 × impact 3/10)`, `lib/spread.js:34`: "The stray-marker refusal matches `acs:` anywhere in a line, including inside ordinary words. A source line such as 'On Macs: …' … is refused … Such a line could never break a target: `inspect` only treats lines containing the full mark name (acs:agreement / acs:model-guide) as markers, and pack blocks match whole marker lines."
  **Goal:** refuse only text that could actually break a target: a line holding a full mark name (`acs:agreement` or `acs:model-guide`, the rule `inspect` uses), or any text containing `acs-pack:` (kept as today; `tests/spread.mjs:33` pins that `See acs-pack:extra.` is refused, and that test stays unchanged). The bare `acs:` substring alone no longer triggers: "On Macs:", "Emacs:" and "tacs:" pass. A real stray `<!-- acs:agreement … -->` line, or any line containing `acs:model-guide`, is still refused.

## READ FIRST

- `lib/audit.js` :406 and :579 (`guideRange`/`inGuide`, `applyFixes`), and :780 (which files the audit scans).
- `lib/spread.js` :34 (the refusal) and `inspect` in `lib/model-guide.js:73-75`. The marker rule your new check must match is there.
- How pack block markers are matched: search `acs-pack:` in `lib/`.
- Earlier deferred items you must not pick up: f3 (UI stale proposal) and s1 (regex backtracking) stay filed.

## OWNS

`lib/audit.js`, `lib/spread.js`, `tests/spread.mjs`, the audit's test file(s) under `tests/` (find them: `tests/audit*.mjs`), and `builds/harness-spread/pr6-commits.md`.

## MUST NOT TOUCH

The guide's audit behavior and its existing tests, which must pass unchanged. `packs/review-gate/**`. Never weaken a test.

## CHECKS

Run each in the foreground and report its exit status and result lines:
- `node tests/spread.mjs`: new cases for "On Macs:", "Emacs:" and "tacs:" accepted, plus a stray `acs:agreement` marker line and an `acs:model-guide` line refused.
- `node tests/audit.mjs`, `node tests/audit-routes.mjs`, `node tests/audit-worktrees.mjs`: new cases showing that a finding inside an agreement block has no fix and that applyFixes refuses a span there, in a Codex AGENTS.md and an agy AGENTS.md. The guide cases are unchanged.
- `node tests/model-guide.mjs`

## STOP

Before editing, compare these outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
