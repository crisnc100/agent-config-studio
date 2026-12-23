# Builder brief: one instruction per finding, one line per problem

You are the builder (Opus 5.5, medium). Work in this worktree only:
`/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-5c385cd8-7843fb5451082e7b`, branch `co/dedupe-review-findings`.
Read `builds/dedupe-review-findings/plan.md` first: its Decisions D1 and D2 and acceptance criteria 1–6 bind you.
Keep it small. Cristian: "dont over engineer it".

## Outcome

**D1 (runtime).** In `packs/review-gate/runtime/review.mjs`, `reviewContext(branch)` (line ~1766) builds the
"Already decided; don't re-raise without new evidence" list; `openFindingsNow(branch, slice)` (line ~4232) builds the
"Open findings from earlier reviews and Grades … report it again if it does" text and returns `ids` as
`[{ record, id }]`. The main review path (line ~5837–5842) calls `reviewContext` first and then appends `open.text` to
`CONTEXT`; the same `CONTEXT` goes to the code reviewer and to the security job (`beginSecurity` builds its job from
`CONTEXT`, line ~4007). A finding that is filed or pre-existing and also `protected: true` on an unclosed review is in
both lists today. Required after the change:
- On the main review path, a pair (record id, finding id) that `openFindingsNow` returns in `ids` is not in the
  "Already decided" list's filed/pre-existing entries. It stays in the open findings text exactly as today.
- Every other entry is unchanged: rejected close decisions (the first block of `decided`), filed/pre-existing entries
  whose pair is not open, entries with the same finding id on a different record. Slice filtering of open findings is
  unchanged; when a slice leaves a phase finding out of the open text, that finding stays in "Already decided".
- Paths with no open findings keep today's output: `--code-only` and eval runs (open is empty), `--fix-check`
  (line ~4452) and `--security-only` (line ~4134) call `reviewContext` without open findings and must produce the same
  text as before.
- `open.ids`, the review record's carried ids, the Grade carry, `--open-findings`, `--summary`, the log shape and every
  gate rule are untouched.
Suggestion (say so before building if you see a problem): give `reviewContext` an optional second argument, the set of
open pairs, and reorder the main path to compute `open` before `reviewContext` so it can pass `open.ids`. Filtering the
pair by matching `review.id` and `finding.id` exactly is a correction to existing logic, not a new rule.

**D2 (reporting guidance).** In both `packs/review-gate/skills/claude/code-review/SKILL.md` and
`packs/review-gate/skills/codex/code-review/SKILL.md`, extend rule 11 ("Show the numbers") with a few plain sentences,
the same meaning in both copies:
- When findings from different reviewers or slices clearly describe the same underlying problem, show it to the
  operator once, listing every source (record and finding id), who raised each, each one's scores, and any difference
  in impact or verdict.
- A shared file and line alone does not make two findings the same problem; keep distinct issues distinct.
- Say which findings are new on this branch and which were already open.
- This changes only how the report reads: the review log, `--summary`, `--deferred` and the PR's Deferred findings
  section keep every finding as recorded.
Keep the wording short. Example the rule should fit: AirFlo #588, review 2026-12-22-13-45-53-359740, f7 (code
reviewer, HIGH) and s1 (security) describe the same accounting exposure with different scores: one line, both ids,
both scores.

## Known context

- Evidence: `~/.claude/review-log.jsonl` lines 4182, 4183, 4190, 4191 (read only). Overlaps there are all
  `protected: true` and `filed: true` (e.g. 2026-12-22-20-23-23-9f214a f3, s1). `blocking()` (line ~1694) excludes filed
  and pre-existing, so protected is the only way such a finding reaches `phaseFindings`.
- Existing tests that read "Already decided": `packs/review-gate/tests/review.close.test.mjs` lines ~417, 562, 580,
  628, 935, 983 and `review.security-only.test.mjs` lines ~192, 202, 295. Model a new test on review.close.test.mjs's
  stub setup (stub `model-id`, `codex`, `claude` CLIs recording prompts; temporary HOME; seeded review-log lines).
- Tests are registered in `tests/SUITE` (header explains lanes); `tests/suite-coverage.mjs` fails if a test file is not
  listed exactly once. Review-gate tests use `ci:packs ci-only`.
- `builds/` is gitignored; build records are added with `git add -f`.

## Editable scope

- `packs/review-gate/runtime/review.mjs` (reviewContext, its main-path caller; nothing else)
- `packs/review-gate/skills/claude/code-review/SKILL.md`, `packs/review-gate/skills/codex/code-review/SKILL.md` (rule 11)
- one new test file `packs/review-gate/tests/review.decided-open.test.mjs`
- `tests/SUITE` (register the new file next to the other review-gate tests)
Anything else the work needs: report it, don't make it.

## Protected

- D1 and D2 in plan.md, in Cristian's words there.
- `packs/review-gate/tests/review.test.mjs` is frozen: never edit it.
- Do not edit any existing test. If an existing assertion conflicts with the outcome, stop and report it.
- No live config edits (`~/.agent-config-studio`, `~/.claude`, `~/.codex`), no new model calls, no dependency analysis,
  no new dependencies, no change to record shapes, `--summary`, `--deferred`, open.ids, gate or close rules.

## Tests the new file must cover

1. A seeded unclosed review on the branch with a finding `filed: true, protected: true` (and one ordinary filed finding
   not protected): run a review; the code reviewer's prompt and the security pass's prompt both list the protected one
   under open findings and not in "Already decided"; the unprotected filed one stays in "Already decided".
2. Same finding id on two records: record A's `f1` is protected+filed (open), record B (a closed review on the branch)
   has a filed `f1`: B's pair stays in "Already decided", A's does not.
3. A rejected decision from a close stays in "Already decided".
4. `--code-only` run with the same seed: the protected filed pair is still in "Already decided" (no open list shown).
5. A slice that excludes the protected finding's file: that pair stays in "Already decided" for that slice.
Run each case once against the unchanged code first, note which fail (1 and 2 should), then make the change.

## Checks (foreground, timeout ≥ 10 min)

- `node --test packs/review-gate/tests/review.decided-open.test.mjs`
- `node tests/run.mjs --list --local >/dev/null && node tests/suite-coverage.mjs`
- `node --test packs/review-gate/tests/review.close.test.mjs packs/review-gate/tests/review.security-only.test.mjs packs/review-gate/tests/review.slices.test.mjs packs/review-gate/tests/review.security.test.mjs packs/review-gate/tests/review.records.test.mjs packs/review-gate/tests/review.findings.test.mjs packs/review-gate/tests/review.fixclose.test.mjs packs/review-gate/tests/review.skills.test.mjs packs/review-gate/tests/review.test.mjs`
- `node --check packs/review-gate/runtime/review.mjs`
Report each command, exit status and result counts; failures with their diagnostic.

## Stop conditions and callbacks

Stop and report (with a recommended answer) if: an existing test conflicts with the outcome; you need an edit outside
the editable scope; you'd add new decision logic beyond the exact-pair exclusion; a check fails twice on the same step;
the brief leaves a choice open. Otherwise resolve it and keep going.

## Builder rules

Commit when done (one or two commits, plain subject lines; `git add -f` for anything under builds/). Never push, open a
PR, merge, or run reviews, grades or other models. Before the last commit, do the sibling check: list each check or
output you changed, every other path reaching the same data (main review, slices runner, fix check, security-only,
--open-findings, eval, --code-only) and mark each applied / not needed (why) / not handled. Put it in your report with
the before/after test results and the commit SHAs.
