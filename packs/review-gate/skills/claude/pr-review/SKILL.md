---
name: pr-review
description: Prepare a finished branch or build tip for a PR. Choose the review lane, run the optional context pass before review, then review code and security together, fix once, check the fixes and close at the tip. The push and PR description follow the close.
allowed-tools: Bash, Read, Edit, Write, Grep, Glob, AskUserQuestion
---

# /pr-review — from a finished branch to an open PR

Read [the GitHub communication guide](./github-communication.md) beside this SKILL.md before drafting a PR description or writing a PR comment or review reply.

Run each step once per finished branch, never per phase.

Triage, fixes, statuses, disputes, deferrals and the close follow the **code-review skill's** Steps 2–3 and its review policy (rules 1–11). `s…` findings follow exactly the same rules as `f…` findings.

## Step 1 — Read the security setting

```bash
SCRIPT="$HOME/.agent-config-studio/review-gate/review.mjs"
node "$SCRIPT" --show-config
node "$SCRIPT" --lane-json
```

`--lane-json` reports the branch lane and reasons from the committed diff. Carry an explicit raise through to the review with `--lane medium` or `--lane high`. Every lane gets the code review and the same security policy.

The `--show-config` output’s `security` field is `security.run` as this review will use it.

- **Security pass.** Config `security.run`: `"off"` (default) | `"required"` | `"always"`, plus `security.timeoutMs` (default 15 minutes). The operator sets it in ACS → Packs → Review gate, which writes the home config. When on, and the change is not docs, tests, static or lockfiles only (or it touches riskPaths; `always` runs every time), a reviewer from the `security` role (ACS → Models → Roles; `REVIEW_SECURITY_REVIEWER=<family>` pins one for a run) reviews the same diff with a security-only prompt, in parallel with the code reviewer, in the role's order with members out of usage last and trying the next role member when one fails. The code review's reviewer, pick, routing, force and team settings never apply to it. Its findings come back in the same review record and FINDINGS_JSON as `s1`, `s2`, … (`source: "security"`), scored by the same rubric, and go through the same fix round, fix check, close, dispute and `--summary`. A tracked repo config or `REVIEW_CONFIG` may only raise `security.run` above the home config's, and `REVIEW_SECURITY=<level>` only raises it for one run. A required pass that failed or was skipped, or a file it owed that no security pass read, makes the merge tier HIGH.
- **When it is off, say so.** Write `Security: not reviewed (security.run is off)` in the report and in the PR description. A PR never reads as security-reviewed when no security pass ran. Never raise the setting on your own; it is the operator's.
- When it is on but the run says the pass was not required (only docs, tests or static files changed), say that instead, with its reason.

## Step 2 — The review: code and security in one record

The builder commits changes to docs, comments and surrounding context made inaccurate by the work in their own commit before review. Commit the build folder as well.

The orchestrator calls the context pass once before review when the branch still needs help with affected docs or comments. In PR mode, write `builds/<slug>/context-brief.json`, run `--check-brief`, and check the writer’s commit with `--check-commit`. The writer puts evidence in `builds/<slug>/docs-table.json` for `pr-facts --check`. When the builder’s updates already cover the change, proceed to review.

Before running the review, read `../code-review/cli.md` relative to this installed SKILL.md. Use only the installed `~/.agent-config-studio/review-gate/review.mjs` (`<review.mjs>`), never a checkout copy.

Run the review **without** `--code-only`, so the security pass runs beside the code reviewer:

```bash
REVIEW_AUTHOR="<builder family>" node "$SCRIPT" --plan <plan.md> "<intent: what the branch delivers, its acceptance criteria, and anything deliberately out of scope>"
```

Omit `--plan` only when no plan exists. For every review, including slices, follow-up reviews and fix checks, pass `--plan <plan.md>` whenever a plan exists and always supply explicit intent covering approved decisions, criteria and exclusions. Never let the script infer intent from the diff. Never include a LOW finding in a fix brief. The review reads the branch's open findings itself, the open standalone security findings and the blocking or protected findings of phase reviews and Grades that no close has judged, and hands them to both reviewers as checks to make, never as decided; `node "$SCRIPT" --open-findings` prints them. A big diff is sliced as the code-review skill says (`--slices`, without `--code-only`).

**From /build.** A /build tip gets the same single review as any branch, run at the tip in this step: it reads the phase reviews' and Grades' open findings itself. Phase reviews and Grades are never closed, except the last Grade's criteria close, which marks its findings `carried`: run it after this review is recorded (`--close <grade-id>`), since a carried finding needs the review that lists it.

## Step 3 — One fix round, one fix check, one close

Close once, at the tip: no `--close` runs before the fix check, so every fix is in the one close's view; a commit after the fix check is unseen until a slice reads it.

1. **Fix round.** Every HIGH and MEDIUM, `f…` and `s…`, goes to the fix round without asking (rule 10): to the builder that wrote the branch, or applied here when no builder did. LOWs are filed. Commit the fixes.
2. **One fix check.** Run it when the fix round committed. Use the original intent and plan.
   ```bash
   REVIEW_AUTHOR="<builder family>" node "$SCRIPT" --fix-check <review-id> --plan <plan.md> "<intent>"
   ```
   It reads the full change from the base of every file changed since the review that the review did not read, and of every file a finding cites; its security pass reads the owed ones. Defer every fix-check finding with a reason, including docs findings. Only a HIGH introduced by the fix itself (`inFix: true`) gets one more look under code-review rule 3. Whatever that slice's fix check finds is deferred.
3. **Close, once.** At the tip, after every fix is committed: `node "$SCRIPT" --close <review-id> --status builds/<slug>/status.json` with the lane’s tests. When the lane rises, the close names a security pass still owed. A clean review closes here too. A sliced review closes every slice at this same HEAD, one after another; a close lists what no pass read (`unseen`): slice exactly those files at the tip (`REVIEW_PATHS=…`) and close the slice.

## Step 4 — Nothing left between the close and the push

The close is the last gate step. Qualifying docs and JS or TS comment edits can follow a complete close. The summary names those edits as text-only and unreviewed. For other uncovered files, follow the code-review skill's slice rule. The context pass never runs a second time.

## Step 5 — Push, then /pr

Every PR body must include a section titled exactly **Deferred findings**, using the deferred and filed findings in --summary with their scores (`none` for an empty closed review, `No review record.` when absent). Include the reviewer and security lines, unmet criteria and the paths of changed existing tests. When chasing a bug, first check `node <review.mjs> --deferred` and merged PR descriptions with `gh pr list --state merged --search "Deferred findings in:body"`. `--deferred` lists this repo by repoId, newest first. Add `--all` for every repo. The trigger is the input or call path named in the issue.

1. Before a reviewed push, `node "$SCRIPT" --summary` must succeed at the tip. For an operator override, the summary records the reason and uncovered files after the push.
2. Push the branch. With the push gate installed, a refusal names the uncovered files: follow the code-review skill's slice rule. Only after the operator says “skip review” for the change may you provide the one-line push override command for the operator to run.
3. Run `/pr` to write the description from the close; it reads the docs table at `builds/<slug>/docs-table.json` (pass `--docs-table` to pr-facts when the table lives elsewhere). Without the pr skill, follow the GitHub communication guide to write the body and open the PR with `gh pr create`.
4. Before applying the merge policy, read `../code-review/merge.md` relative to this installed SKILL.md. Agents merge only through merge.mjs, which follows the review gate's merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button. Unless policy is off, run once and report the output. A missing policy field leaves the decision to merge.mjs.
   ```bash
   POLICY=$(node "$SCRIPT" --tier-json 2>/dev/null | jq -r '.policy // "unknown"')
   [ "$POLICY" = off ] || node ~/.agent-config-studio/review-gate/merge.mjs
   ```

## One report

Report once, after the close: what was fixed, what was deferred and what was filed, each with its numbers (rule 11); the security line from Step 1; what the context pass changed (or that it changed nothing) and the changes it proposes for instruction files; and the PR link.
