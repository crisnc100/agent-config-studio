---
name: code-review
description: Single-pass code review of the current branch's diff. The reviewer comes from the `reviewer` role in ACS (Models → Roles), each family at its own flavor effort; name any family, "premium", "both" or "claude" (the multi-agent team) to choose for one run. Every finding must quote the code it cites, checked by script. Every HIGH and MEDIUM goes to one fix round without asking, applied by the builder that wrote the branch (or the agent, when no builder did); a fix check follows once, what it leaves is deferred, and the outcome is logged and reported once. The script never fixes; no loop.
allowed-tools: Bash, Read, Edit, Write, Grep, Glob, AskUserQuestion
---

# /code-review — review → fix → one report

Review the committed diff for **code correctness** — bugs, regressions, edge cases, error handling, data integrity — judged against what the branch was supposed to do. **One review pass** by a reviewer from the pool; every HIGH and MEDIUM then goes straight to one fix round, without asking (rule 10 below). Fixes go to the builder subagent that wrote the branch, or I apply them in-context when no builder did — no loop.

Scope: code correctness vs. what was built. **Not** product direction, and not security: this skill runs the review with `--code-only`, so it never starts a security pass, whatever the review config says.

## Step 1 — Run the review (single pass, read-only)

Before running Step 1, read `cli.md` beside this SKILL.md.

Commit the work and build folder first. Use only the installed `~/.agent-config-studio/review-gate/review.mjs` (`<review.mjs>`), never a checkout copy. The remote default branch is the base unless overridden.
```bash
REVIEW_SCRIPT="$HOME/.agent-config-studio/review-gate/review.mjs"
REVIEW_AUTHOR="<builder family>" node "$REVIEW_SCRIPT" --code-only ${PLAN_FILE:+--plan} ${PLAN_FILE:+"$PLAN_FILE"} "<intent: what the branch delivers, its acceptance criteria, and anything deliberately out of scope>"
```
Set `PLAN_FILE` to the branch plan path, leaving it unset only when no plan exists. For every review, including slices, follow-up reviews and fix checks, pass `--plan <plan.md>` whenever a plan exists and always supply explicit intent covering approved decisions, criteria and exclusions. Never let the script infer intent from the diff. Never include a LOW finding in a fix brief. The script also reads the adjacent log.md and decided findings. A missing supplied plan refuses. Decided stays decided: closed rejections on the same branch and repository are passed in as "already decided; don't re-raise without new evidence".
The first line names the runtime and its path; an old runtime that cannot log head is labelled and cannot cover a close.
Cross-vendor checks follow the review gate's crossFamily setting (default prefer: another vendor when available, never a blocker; the run names who checked and why). Use the reviewer role (`model-id --role reviewer --json`). Honor the requested tier, report the reviewer and reason, and relay configuration failures. The reviewer cannot edit or commit. Parse FINDINGS_JSON and retain review and finding IDs, including disputed and unlocated findings. Each quote must match HEAD within five lines with whitespace normalization only. Keep unverified quotes outside the findings and report disputes. A verifier failure keeps findings and warns.

**Docs focus.** Commit docs and any optional context pass once before review. Use `REVIEW_PATHS` with `--focus docs` to check claims, lost rationale, directives and code-line changes in a docs slice.

**Big diffs: review in slices.** The prompt inlines at most 120k characters of diff; over that, the run warns and names the largest top-level folders.
Slice the one commit instead: run the review once per path group with `REVIEW_PATHS=<pathspec>,<pathspec>` (git pathspecs, comma- or newline-separated; config `paths` also works). A list that matches no changed file is refused.
Each slice gets its own record, findings and close, and a sliced close ignores later changes outside its paths. Close once, at the tip: commit every fix first, then close every slice at the same HEAD, one after another, and close nothing before that.
**Run the slices in parallel:** `REVIEW_AUTHOR="<builder family>" node "$REVIEW_SCRIPT" --slices "<group>;<group>" [--jobs N] --code-only --plan <plan.md> "<intent>"` runs groups in this checkout (default 4 jobs). Track long runs in the background and wait. Parse SLICES_JSON, rerun only failed groups, then fix, check and close each review ID.
The slices together must cover every file of the diff: the push gate and `--summary` accept them only then, and a missing slice blocks the push and names the uncovered files. Coverage is by content and only a closed review grants it: a late commit needs only its own files as one more slice, closed at the tip, and slices closed earlier still count.

**What the push gate accepts.**
- A changed file is covered only when its exact path, state at the base and state at the tip are in the read list of a prompt manifest: what a review's or its fix check's reviewer was actually shown, from a close in this repository at a commit the tip descends from. Nothing is inferred from diff text, a Grade grants nothing, and a record from before manifests covers nothing (the refusal says the close predates prompt manifests: run one fresh review at the tip).
- The tip needs one close at it (or followed only by `builds/` commits), so the tests ran there. `builds/` files need no coverage.
- What no pass read is unseen: a close lists it (`unseen`) and is partial, and the push names it. Slice what is outstanding at the tip, those files (`REVIEW_PATHS=…`, plus any `REVIEW_BASE=…` the close prints) and any file an open finding cites, plus dependencies or context when there is a reason, and close that slice. That covers any commit after the fix check (tests too) and a file the size cap left out.
- Binary, oversize and submodule changes are named as not read and make the tier HIGH; they never block the push.

**Update a reviewed branch by merging the default branch into it, never by rebasing** (a rebase changes every state). After the merge, a file only the default branch changed needs nothing, a file only the branch changed keeps its read, and a file both sides changed is unseen until a slice at the tip reads it; re-close the existing review at the merge tip so the tests run there. The base moves to the default branch only through the commit `refs/remotes/origin/HEAD` names (a symbolic ref to an existing `refs/remotes/origin/<branch>`, read locally, never set by the gate, never from `REVIEW_BASE` or config `base`), and only for a push to `origin`. A review on another branch or in another clone covers nothing. Generated dependency lockfiles (package-lock.json, yarn.lock, pnpm-lock.yaml, Cargo.lock, go.sum and the others the gate lists, by exact file name in any folder) are exempt by default; the refusal and `--summary` name every exempt file as not reviewed, so the PR shows them. The operator can list more files in `coverageExempt` (globs, like `riskPaths`) or turn the defaults off with `"coverageExemptDefaults": false`: in the home config (`coverageExempt` also through `REVIEW_COVERAGE_EXEMPT`) or an untracked repo config, never a tracked one. A tracked repo config never drops these home-config values either: the home file's `coverageExempt`, `coverageExemptDefaults`, `grokMcpAllow`, `verifyCmd`, `classifier` and `base` stay in force over it. Agents don't add to the list on their own.

Parse the `===FINDINGS_JSON===` block (and/or read `reviews/latest/code-review.md`). Keep reviewId and each finding's id for the status file.

## Step 2 — Triage, then fix without asking

The JSON splits three lists: `findings` (quote located), `disputed` (a second opinion REFUTED it, with its evidence) and `unverified` (the quote isn't in the code). Show disputed findings with both sides, and unverified ones as carried unlocated findings with their stored severity. Every non-filed finding in all three lists needs a status at close.

Verify every remaining finding against the actual code before fixing (you have the diff loaded):
- **Keep the scores and derived severity.** The script derives severity from scores; reviewer labels are comparison text only. Scores cannot change in triage.
- **Derived severity.** Reviewers supply likelihood and impact (integers 1–10), protected (boolean) and a concrete trigger. HIGH is risk ≥ 40, or protected with likelihood ≥ 3; LOW is unprotected risk ≤ 10, or protected with likelihood 1, and is filed (a filed protected LOW is marked `[protected]` in `--summary` and named `filed protected` in the merge tier); MEDIUM is the rest, including protected with likelihood 2, which is never filed. Fix HIGH first, then MEDIUM. HIGH, MEDIUM and all unscored findings block until fixed, REFUTED or waived. Invalid scores are re-asked once; still-unscored findings block as MEDIUM. Legacy unscored LOW findings also block. Filed findings need no close status, are already decided, and are fixed only when the operator picks them. Grade criterion FAILs stay HIGH and are never filed.
- **Threat model.** The rubric tells reviewers who the gate defends against: one operator on their own repositories, with honest AI builders that make mistakes and that repository content can steer. Failures, timeouts, cut-off diffs, credit for unread content, weakened tests and ignored settings score at normal likelihood; a hostile outside contributor, crafted file names or paths and unusual git config, attributes or drivers score likelihood 1.
- **Protected cases.** A demonstrated reachable exploit, stored data lost beyond ordinary undo, wrong money, or a way around the review gate in the gate's own logic: the push check, the close, a dispute or a waiver accepting work it should refuse.
  Guard command phrasings (agent-guard) are not protected; score them by likelihood × impact because the guard is an accident barrier.
- **Reject with evidence.** Record a reason and file:line or test evidence. A blocking finding (HIGH, MEDIUM or unscored) rejection needs a REFUTED verdict from --dispute, an earlier REFUTED verdict referenced on the same branch and repository, or an operator waiver. One real verdict per finding; no back-and-forth. NO-VERDICT means it stands and may be retried. If CONFIRMED, fix it. When the reviewer role has only one family, so no second family can give a verdict, only an operator waiver can reject the finding: --waive from a real terminal is the operator's own tool, and agents never ask for it (rule 9).
- **Pre-existing findings.** A reviewer marks `preExisting: true` when the defect exists at the base and this branch neither introduced it nor made it newly reachable; the script then records `inDiff`: whether any of its places is within 3 lines of a line the branch changed (the merge-base review diff). `preExisting: true` with `inDiff: false` is pre-existing: it never blocks, needs no status, is never deferred, and `--summary` lists it with its score under "Pre-existing (not introduced here)". A protected one is listed first as "Pre-existing HIGH" and makes the merge tier HIGH (no agent merge past a known exploit) without blocking the close. With `inDiff` true or null the claim is ignored and the finding blocks as usual. Original review findings only; a fix-check finding is never pre-existing.
- **Grouped findings.** One defect in several places comes back once, with its other places in `instances` (file, line and quote each). Each instance is quote-checked; an unlocated one is dropped with a note. Fix every place: one status covers them all, and a fixed grouped finding needs the fix check to have read every instance's file.

Phase reviews stay findings-only, including the last phase. Pass open findings to pr-review. Close even clean tip reviews, with statuses for every non-filed finding.

**One report, after the fix round and the fix check:** what was fixed, what was deferred and what was filed, each with its numbers (rule 11), plus any product-choice fix the operator may reverse. Fixing the filed items is optional.

If **no findings survive triage**, still close the review after recording any rejections; a clean report alone is not ready for a PR.

**Log the outcome** optionally for telemetry — confirmed = findings that held up and were fixed, rejected = the rest. --log-outcome is telemetry only; it never closes a review. This is how the unranked pool earns a ranking:
```bash
node "$REVIEW_SCRIPT" --log-outcome <reviews-ts> <confirmed> <rejected>   # e.g. 2026-10-14-11-46-58 2 1
```
For `both`, log each run's folder with its own counts.

## Step 3 — Apply the fixes

If a builder subagent wrote the branch, send it the HIGH and MEDIUM findings and have it fix the **real cause**. Otherwise fix the real cause directly with Edit/Write — you already have the diff loaded. Keep fixes minimal and faithful to the finding; don't suppress or paper over.

Then run the project's linter/formatter on the changed files (whatever the repo uses — e.g. `npm run lint`) and commit the fixes before closing, never after. Fixes never get a full re-review. Write a status file keyed by finding id; unknown keys and any severity field refuse:

```json
{"f1":{"status":"fixed","response":"real"},"f2":{"status":"rejected","reason":"<why>","evidence":"<file:line or test>","response":"wrong","refutedBy":{"review":"<prior review id>","finding":"<prior finding id>"}}}
```

After the fix check, defer its x… findings. A Grade recheck’s r… findings or a criterion still failing its recheck may also be deferred: `{"x1":{"status":"deferred","reason":"<why>","fix":"<fix idea>"}}`. The reason is required; any severity or score field refuses; an original finding can't be deferred.

Label what each fixed or rejected finding turned out to be with `response`; a close without one refuses: on `fixed`, `"real"` or `"unimportant"` (fixed, though not worth it), required on every fix; on `rejected`, `"wrong"` (not a defect) or `"intentional"` (the behavior is meant), required on every rejection, e.g. `{"f2":{"status":"rejected","reason":"<why>","evidence":"<file:line>","response":"intentional"}}`. A label never replaces the REFUTED verdict or waiver a blocking rejection needs. `node "$REVIEW_SCRIPT" --noise-report [--since <date>] [--all]` counts, per reviewer family and severity band, real / unimportant / wrong / intentional / unlabeled / deferred / filed / pre-existing findings from each review's latest close (this repository unless `--all`); legacy statuses count as unlabeled.

Omit refutedBy when using this review's own REFUTED verdict or a waiver. To dispute a serious finding, the orchestrator runs the first command below once for a real verdict. Then close against the committed fixes:

```bash
node "$REVIEW_SCRIPT" --dispute <review-id> <finding-id> --reason "<why>" --evidence "<file:line or test>"
node "$REVIEW_SCRIPT" --close <review-id> --status builds/<slug>/status.json
node "$REVIEW_SCRIPT" --summary
```

LOW and MEDIUM close with targeted tests; HIGH closes with the test command CI runs when it finishes locally in about 15 minutes without Docker, otherwise with targeted tests and CI running the rest. At HIGH the close records whether CI runs the full suite (the operator's `fullSuite` setting) or "not configured".

Read the branch’s lane with `node "$REVIEW_SCRIPT" --lane-json` before reviewing. Raise it with `--lane medium` or `--lane high` on the review when warranted. The close reports a security pass still owed if the lane rose. Use `--test-cmd` or the configured verifyCmd fallback. If no tests exist, give `--no-tests` a reason. A blocking or protected finding marked fixed needs the review's one fix check: after the fix round the orchestrator runs `REVIEW_AUTHOR="<builder family>" node "$REVIEW_SCRIPT" --fix-check <review-id> --plan <plan.md> "<intent>"` once. It reads, from the base, every file changed since the review that the review did not read and every file a finding it is asked about cites, and the close accepts `fixed` only when that check was asked about the finding and read every file it cites (every instance's file for a grouped finding); a finding with no recorded file (unlocated or ambiguous), or whose files are back at their base state (the fix landed in another file, or restored them), needs only the asking. A cited file too big for the fix check's prompt stays unread: run a fresh review at the tip without --code-only (as /pr-review runs it; rule 8), which is handed the unclosed review's open findings, or have the operator waive that finding. Its security pass reads the files of that set the security pass owes. A Grade's own findings are never fixed at its close: the tip review reads them as open findings, and the Grade's close marks them `carried`. Defer every fix-check finding with a reason. Only a HIGH introduced by the fix itself (`inFix: true`) gets one more look under rule 3. An earlier REFUTED verdict can settle a re-raised finding through refutedBy; do not reopen the dispute without new evidence. Builders commit at phase end and never run reviews, grades or other models themselves; the orchestrator handles them and opens the PR.

## Review policy (rules 1–11)

1. A review never pauses for the operator: no agent asks him to run a command or approve a fix during the review cycle.
2. First round: every HIGH and MEDIUM from the original review is fixed, or rejected with a REFUTED verdict from a different model (`--dispute`). Nothing is deferred in this round; LOWs are filed automatically.
3. One fix round, then one fix check. Defer every fix-check finding with a reason, at every severity: `{"x1":{"status":"deferred","reason":"<why>","fix":"<fix idea>"}}`. The reason is required, `fix` is optional (the reviewer's suggestion shows otherwise), and the reviewer's score stands. The close then completes; there is no second round. One exception, in this flow rather than in the gate: when the fix check raises a HIGH in the fix itself (`inFix: true`), defer it at close (the close completes), fix it in one more commit, then review that commit's files as one slice (`REVIEW_PATHS=<those files>`) and close the slice at the tip; whatever that slice's own fix check finds is deferred. Hard stop: no third pass.
4. Grade: a criterion still failing after one fix round and its one recheck may be deferred as "criterion not met" with the same status shape, and so may the recheck's own `r…` findings. It never silently passes.
5. The PR body (`--summary`) lists, in order: "Acceptance criteria not met", deferred HIGHs, then all other deferred findings; `--deferred` lists them too. Agents merge only through merge.mjs, which follows the review gate's merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button. The merge is the approval, and the operator can send the branch back.
   Before interpreting the merge tier or running merge.mjs, read `merge.md` beside this SKILL.md.

6. Agents never re-rate a finding (severity and score fields stay refused), defer in the first round, edit, re-log or forge review records, or ask the operator to run `--waive`.
7. No agent rewrites a reviewed branch's history: no squash, split or rebase after a review or Grade, and no force push. Update a reviewed branch by merging the default branch into it, never by rebasing.
8. An unexpected gate refusal: one fresh review of the final branch through the normal path, then a clean close. A refusal after merging the default branch is not unexpected: re-close the existing review at the merge tip, and slice-review only the both-sides files it names (`REVIEW_PATHS`) and close that slice there; never a fresh review of the whole branch. If the gate still refuses, stop and tell the operator in chat, quoting the gate's message.
9. `--waive` remains the operator's own emergency tool from the operator's terminal. Only after the operator says “skip review” for the change may the agent provide the one-line `REVIEW_GATE_OVERRIDE` push command for the operator to run. Agents never offer the command unprompted or run it themselves.
10. No confirmation before fixing: every HIGH and MEDIUM goes straight to the fix round, or is disputed with proof, without asking. A finding that is really a product choice gets the safe fix by default and is named in the report so the operator can reverse it. The operator hears once, after the fix round and fix check: what was fixed, deferred and filed, each with its numbers (rule 11). When the rule 3 slice ran, that report comes after the slice's close. Fixing the filed items is optional.
11. Show the numbers: every finding shown to the operator carries its scores, e.g. `LOW 6/100 (likelihood 2/10 × impact 3/10)`, or `unscored`, never just the word. The report, `--summary` and `--deferred` print them that way. When findings from different reviewers or slices clearly describe the same problem, show it once: list every source (record and finding id), who raised each, each one's scores, and any difference in impact or verdict. A shared file and line alone does not make two findings the same problem; keep distinct issues distinct. Say which findings are new on this branch and which were already open. This changes only how the report reads: the review log, `--summary`, `--deferred` and the PR's Deferred findings section keep every finding as recorded.

Use `node <review.mjs> --rubric` for the current version and score anchors. `~/.agent-config-studio/review-gate/calibration.md` contains the eight reference cases; run `node <review.mjs> --calibrate` (or `--calibrate copy.md`) after rubric changes or when evaluating a new model. Historical log records retain their stored bands and filing decisions.

Every PR body must include a section titled exactly **Deferred findings**, using the deferred and filed findings in --summary with their scores (`none` for an empty closed review, `No review record.` when absent). Include the reviewer and security lines, unmet criteria and the paths of changed existing tests. When chasing a bug, first check `node <review.mjs> --deferred` and merged PR descriptions with `gh pr list --state merged --search "Deferred findings in:body"`. `--deferred` lists this repo by repoId, newest first. Add `--all` for every repo. The trigger is the input or call path named in the issue.
