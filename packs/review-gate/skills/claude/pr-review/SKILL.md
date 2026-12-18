---
name: pr-review
description: Prepare a finished branch or build tip for a PR. Choose the review lane, run the optional context pass before review, then review code and security together, fix once, check the fixes and close at the tip. The push and PR description follow the close.
allowed-tools: Bash, Read, Edit, Write, Grep, Glob, AskUserQuestion
---

# /pr-review — from a finished branch to an open PR

Read [the GitHub communication guide](./github-communication.md) beside this SKILL.md before drafting a PR description or writing a PR comment or review reply.

This skill owns the order. Each step below runs once, in this order, and never per build phase:

```
SETTING  read security.run and the review lane
CONTEXT  optional context pass before review, at the orchestrator’s call
REVIEW   code + security in parallel → one record (open standalone security findings go in as context)
FIX      one fix round, committed
CHECK    one --fix-check per review when the fix round committed
CLOSE    one close at the tip: the tests run once, nothing is closed before it
SHIP     push → /pr writes the description → merged per the merge policy (merge.mjs, or the operator)
```

Triage, fixes, statuses, disputes, deferrals and the close follow the **code-review skill's** Steps 2–3 and its review policy (rules 1–11). `s…` findings follow exactly the same rules as `f…` findings.

## Step 1 — Read the security setting

```bash
SCRIPT="$HOME/.agent-config-studio/review-gate/review.mjs"
node "$SCRIPT" --show-config
node "$SCRIPT" --lane-json
```

`--lane-json` reports the branch lane and reasons from the committed diff. Carry an explicit raise through to the review with `--lane medium` or `--lane high`. Every lane gets the code review and the same security policy. LOW and MEDIUM close with targeted tests (`--test-cmd "<targeted command>"`); HIGH closes with the test command CI runs when it finishes locally in about 15 minutes without Docker, otherwise with targeted tests and CI running the rest. At HIGH the close also records whether CI runs the full suite (the operator's `fullSuite` setting) or "not configured".

The `--show-config` output’s `security` field is `security.run` as this review will use it. Every step runs the installed runtime, never a copy in the checkout, which is the branch's own code and could write false review evidence.

- **Security pass.** Config `security.run`: `"off"` (default) | `"required"` | `"always"`, plus `security.timeoutMs` (default 15 minutes). The operator sets it in ACS → Packs → Review gate, which writes the home config. When on, and the change is not docs, tests, static or lockfiles only (or it touches riskPaths; `always` runs every time), a reviewer from the `security` role (ACS → Models → Roles; `REVIEW_SECURITY_REVIEWER=<family>` pins one for a run) reviews the same diff with a security-only prompt, in parallel with the code reviewer, in the role's order with members out of usage last (the security role is exempt from crossFamily) and trying the next role member when one fails. The code review's reviewer, pick, routing, force and team settings never apply to it. Its findings come back in the same review record and FINDINGS_JSON as `s1`, `s2`, … (`source: "security"`), scored by the same rubric, and go through the same fix round, fix check, close, dispute and `--summary`. A tracked repo config or `REVIEW_CONFIG` may only raise `security.run` above the home config's, and `REVIEW_SECURITY=<level>` only raises it for one run. A required pass that failed or was skipped, or a file it owed that no security pass read, makes the merge tier HIGH.
- **When it is off, say so.** Write `Security: not reviewed (security.run is off)` in the report and in the PR description. A PR never reads as security-reviewed when no security pass ran. Never raise the setting on your own; it is the operator's.
- When it is on but the run says the pass was not required (only docs, tests or static files changed), say that instead, with its reason.

## Step 2 — The review: code and security in one record

The builder commits changes to docs, comments and surrounding context made inaccurate by the work in their own commit before review. Commit the build folder as well.

The orchestrator calls the context pass before review when the branch still needs help with affected docs or comments. In PR mode, write `builds/<slug>/context-brief.json`, run `--check-brief`, and check the writer’s commit with `--check-commit`. The writer puts evidence in `builds/<slug>/docs-table.json` for `pr-facts --check`. When the builder’s updates already cover the change, proceed to review.

Run the review **without** `--code-only`, so the security pass runs beside the code reviewer:

```bash
REVIEW_AUTHOR="<builder family>" node "$SCRIPT" --plan <plan.md> "<intent: what the branch delivers, its acceptance criteria, and anything deliberately out of scope>"
```

For every review, including slices, follow-up reviews and fix checks, pass `--plan <plan.md>` whenever a plan exists and always supply explicit intent covering approved decisions, criteria and exclusions. Never let the script infer intent from the diff. Never include a LOW finding in a fix brief. Set `REVIEW_AUTHOR` to the family that built the branch on the review, every slice and the fix check: under crossFamily prefer an automatic reviewer pick refuses to run without it, skips the author's vendor and members out of usage, and falls back to the author's vendor at once (said in the reviewer line and `--summary`) when no other vendor is usable. The review reads the branch's open findings itself, the open standalone security findings and the blocking or protected findings of phase reviews and Grades that no close has judged, and hands them to both reviewers as checks to make, never as decided; `node "$SCRIPT" --open-findings` prints them. A big diff is sliced as the code-review skill says (`--slices`, without `--code-only`).

**From /build.** A /build tip gets the same single review as any branch, run at the tip in this step: it reads the phase reviews' and Grades' open findings itself. Phase reviews and Grades are never closed, except the last Grade's criteria close, which marks its findings `carried`: run it after this review is recorded (`--close <grade-id>`), since a carried finding needs the review that lists it.

## Step 3 — One fix round, one fix check, one close

Close once, at the tip: no `--close` runs before the fix check, so every fix is in the one close's view; a commit after the fix check is unseen until a slice reads it.

1. **Fix round.** Every HIGH and MEDIUM, `f…` and `s…`, goes to the fix round without asking (rule 10): to the builder that wrote the branch, or applied here when no builder did. LOWs are filed. Commit the fixes.
2. **One fix check.** Run it when the fix round committed. When the context pass ran after a fix and its commit followed the review being checked, include the docs focus:
   ```bash
   REVIEW_AUTHOR="<builder family>" node "$SCRIPT" --fix-check <review-id> --plan <plan.md> "<intent>" --focus docs --context-commit <the context pass's commit>
   ```
   Use plain `--fix-check <review-id>` (with the same `REVIEW_AUTHOR`) when there is no post-review context commit. With the docs focus, the prompt names the context commit and checks its docs and comments against the code while reviewing the rest of the fix. It reads the full change from the base of every file changed since the review that the review did not read, and of every file a finding cites; its security pass reads the owed ones, and one that failed or was skipped makes the merge tier HIGH. Defer every fix-check finding with a reason, including docs findings. Only a HIGH introduced by the fix itself (`inFix: true`) gets one more look under code-review rule 3. Whatever that slice's fix check finds is deferred. The deferrals reach **Deferred findings** with their scores.
3. **Close, once.** At the tip, after every fix is committed: `node "$SCRIPT" --close <review-id> --status builds/<slug>/status.json` with the lane's tests: LOW and MEDIUM close with targeted tests (`--test-cmd "<targeted command>"`); HIGH closes with the test command CI runs when it finishes locally in about 15 minutes without Docker, otherwise with targeted tests and CI running the rest. At HIGH the close records the operator's `fullSuite` setting or "not configured". When the lane rises, the close names a security pass still owed. A clean review closes here too. A sliced review closes every slice at this same HEAD, one after another; a close lists what no pass read (`unseen`): slice exactly those files at the tip (`REVIEW_PATHS=…`) and close the slice.

## Step 4 — Nothing left between the close and the push

The close is the last gate step. Qualifying docs and JS or TS comment edits can follow a complete close. The summary names those edits as text-only and unreviewed. For other uncovered files, follow the code-review skill's slice rule. The context pass never runs a second time.

## Step 5 — Push, then /pr

1. Before a reviewed push, `node "$SCRIPT" --summary` must succeed at the tip. For an operator override, the summary records the reason and uncovered files after the push. The PR body carries the `--summary` reviewer lines (`Reviewer:` and `Security:`) and its **Deferred findings** section, plus any unmet criteria and the paths of changed existing tests.
2. Push the branch. With the push gate installed, a refusal names the uncovered files: follow the code-review skill's slice rule. Only after the operator says “skip review” for the change may you provide the one-line push override command for the operator to run.
3. Run `/pr` to write the description from the close; it reads the docs table at `builds/<slug>/docs-table.json` (pass `--docs-table` to pr-facts when the table lives elsewhere). Without the pr skill, follow the GitHub communication guide to write the body and open the PR with `gh pr create`. Include the `--summary` reviewer and security lines, its **Deferred findings** section, any unmet criteria, and the paths of changed existing tests.
4. Agent merge: read the merge policy from `--tier-json`; unless it is `off`, run `node ~/.agent-config-studio/review-gate/merge.mjs` once, as rule 5 of the review policy says, and report the one line it prints. merge.mjs always reads the tier from the installed runtime, `~/.agent-config-studio/review-gate/review.mjs`, never from a script in the checkout, and refuses when that runtime is missing. A runtime whose `--tier-json` has no `policy` field counts as not off, and merge.mjs decides. Agents merge only through merge.mjs, which follows the review gate's merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button.
   ```bash
   POLICY=$(node "$SCRIPT" --tier-json 2>/dev/null | jq -r '.policy // "unknown"')
   [ "$POLICY" = off ] || node ~/.agent-config-studio/review-gate/merge.mjs
   ```

## One report

Report once, after the close: what was fixed, what was deferred and what was filed, each with its numbers (rule 11); the security line from Step 1; what the context pass changed (or that it changed nothing) and the changes it proposes for instruction files; and the PR link.
