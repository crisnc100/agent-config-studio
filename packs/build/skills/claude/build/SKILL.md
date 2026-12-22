---
name: build
description: "Build through Frame, Bar, and Judge. Choose direct work, a lightweight builder call, or planned phases. The owner verifies acceptance every time. Use a dedicated Grade only when a trigger applies. Applicable review and human approvals still run."
---

# /build — the Frame, Bar, Judge build loop

The driver confirms the outcome (**Frame**), approves the acceptance criteria (**Bar**), and judges the result (**Judge**). The owner verifies acceptance and coordinates any builder and independent checks.

## Choose the workflow

| Path | When it fits | How it runs |
|---|---|---|
| Routine direct | Bounded, reversible, mechanical work with clear checks | Follow the working agreement's inline rule. Record acceptance inline. |
| Lightweight | A small, single outcome a builder can deliver in one call | Use the existing brief or state the outcome and bar inline for approval. Brief the builder with the builder brief contract below. Verify the committed diff, and run `/pr-review` when the branch is ready for its PR (a checkpoint before that may use `/code-review`). |
| Full | Work that needs planning, coordination, or checkpoints | Use the four phases below with the existing plan and approvals. |

A pure question uses the question or investigation workflow. If the scope or evidence outgrows a lightweight brief, write the plan and use the full loop.

## Acceptance and dedicated Grade

At planning, choose the smallest path that can reliably deliver the goal. Consider the consequences of a mistake, how easily the work can be reversed, what tests can prove, and what the selected builder has demonstrated. Record the path and one reason in the existing brief or inline for small work. Revisit the choice as evidence changes. When capability is uncertain, narrow the task, select a suitable eligible builder, or strengthen the checks.

The PR owner, or the owner of direct work, must judge acceptance on every path. Derive observable criteria from the user's goal, constraints, and approved decisions, including relevant failure paths. Name the source, expected result, and verification for each. Check the criteria against the original request before work and at handback. Keep existing human approvals of the plan, bar, and delivery, and follow applicable code review, security, and close rules independently.

Before accepting any phase, fix or polish result, the work owner checks every owner decision in `plan.md`, including earlier approvals. Directly verify each approved visible behavior without automated coverage. Verify the evidence against the delivered result and ask the independent reviewer, when applicable, to challenge coverage and correctness. Record each criterion's expected and observed results, evidence, and PASS or FAIL in the existing brief or status, or inline for small work. Missing proof is unverified and cannot pass. Refresh affected checks and evidence after fixes and disclose any unresolved criteria at handback.

**Use a dedicated judge if any of these five conditions applies.**

1. The operator explicitly asks for one.
2. A credible failure could irreversibly lose or corrupt existing data or cause another consequential action that cannot be undone. Name the failure and what recovery cannot restore.
3. A migration could leave inconsistent state after interruption, retry, or rollback, and rehearsal and reconciliation leave a material integrity question.
4. Executable checks alone cannot establish a critical requirement. Name the consequence of a wrong PASS and the inference the judge must examine.
5. The reviewer and PR owner still disagree on a material acceptance verdict after a targeted evidence check. The disagreement must affect whether the work meets the goal or can safely ship.

Task size, review lane, and migration alone are insufficient. Record dedicated judge yes/no and why at planning. Check again before the final tip review when possible, after independent review, and before handback, including after fixes. Apply the same triggers whenever they surface, including during review. When required, run Grade on the committed result before the final tip review when possible. Link the Grade evidence and record, including anything unresolved. Otherwise skip Grade entirely, including model resolution and calls, artifacts, logs, recheck, criteria close, and Grade-only dependencies. Applicable code review, security, and the normal close still proceed.

The owner remains responsible for verification. Resolve factual disputes with targeted checks and interpretation from the brief, repository, and decisions log. The judge examines the original requirements, relevant decisions, evidence, and precise risk. Resolve missing evidence with checks and bring only a specific unresolved choice to the architect to take to the operator with its consequences and a recommendation.

## Model architecture (who runs each stage)

The session model orchestrates and guides. A builder implements delegated work. The owner verifies acceptance, and the human judges. Families come from the ACS roles (`model-id --role <role>`).

| Stage | Runner | How |
|---|---|---|
| Understand (explore) | orchestrator + read-only exploration subagents | conclusions only come back; bulk file dumps stay out of the orchestrator's context |
| Shape: draft spec + bar | orchestrator | native |
| Shape: **Bounce** (attack the plan; a plan of more than one PR, or when the architect asks) | `advisor` role, read-only | gates.md |
| Build (guided steps) | `builder` role; the recorded family and effort (below) | the guided-step loop below |
| **Grade** (when required, verify build vs bar) | `judge` role, read-only, picked by `model-id --pick judge` (below) | gates.md |
| Judge | the human | yes/no against the bar |

**Required Grade.** Cross-vendor checks follow the review gate's crossFamily setting (default prefer: another vendor when available, never a blocker; the run names who checked and why). Use `model-id --pick judge`. With crossFamily off take the first usable member. If all are exhausted, the first eligible member wins. The pick always excludes this build's orchestrator: a family never grades work it orchestrated. **Never wait on a grader:** if the picked one cannot run, pick once more without it and grade with that. The Judge handoff names the grader and, when `sameVendor` is true, the pick's `why`.

### Choose the builder once per task

First read the task's plan and latest handoff. If either has a builder record, load the current record into `BUILDER_RECORD` before routing any phase, fix or resume. A fresh worker still uses the same family and effort. An explicit operator change or a recorded replacement updates that record.

For a new task, an operator-named member of the configured builder lineup wins (`/build <family> [effort]` or plain English). An explicit name follows the direct-family pause behavior. Otherwise use the configured picker once. At Frame, set `NEW_VISUAL_DESIGN=true` only if the task needs genuinely new frontend visual direction. Frontend logic, implementation of a settled design, backend and database work use the regular strategy. When the task-fit strategy is configured, set `TASK_SUMMARY` to the absolute path of a short regular file with the objective and constraints, using the existing build materials.

Before selecting or restoring a builder, read `selection.md` beside this SKILL.md.

Apply the role’s orchestration exclusions. Save the picker JSON, Frame choice and cumulative exclusions in the plan, brief or handoff. Validate membership, ID and saved effort before dispatch or attribution. Stop on mismatch. Replace a confirmed paused automatic pick and confirm a named override against the request.

Log a confirmed pause, quota limit or startup failure before replacing a builder. Check the tool's diagnostics and the worktree. Generic errors, timeouts and cancellation can leave edits. Hand off completed commits, checks and results, remaining work and any partial changes (including untracked files) before dispatching a replacement. Preserve earlier exclusions, add the failed family with the evidence, clear the current record and named-family input for the new pick, and use every exclusion with the original Frame decision. Save the replacement record and report the change. Each failed family is tried at most once in the automatic replacement chain. When the picker reports no eligible builder, show its reasons and stop that chain.

When output misses the bar, check the brief first. Fix any gap and re-issue it to the same family. If the brief was adequate, automatically redo the work with another eligible builder-role family. Carry forward the handoff and record the reason for the switch. Honor an explicit operator constraint to use only the named family. If the second builder also misses the criterion, surface the scope issue to the operator.

### The builder brief

Use this contract for every message assigning work to a builder, new or running. The writer chooses the structure, wording and length. That freedom covers how a brief says things, not what it requires: a brief never relaxes, or adds an exception to, an owner decision, scope limit, check or stop condition on its own authority. Read `model-id --flavor <family>` for the recorded builder before writing it.

A follow-up, fix or polish message in the same builder thread, with intact context and unchanged scope, may send only what changed plus the relevant owner decisions, constraints and verification expectations; earlier obligations, the sibling check included, still hold. A first brief, a new builder (fresh phase workers and handoffs included), changed scope or uncertain context needs a self-contained brief. It conveys the callback contract, builder rules and sibling check below, and:

- **Outcome:** the observable outputs on every relevant path, early returns included, never only a purpose. Name exactly what the check measures, and the source of truth for any exception. Never call a sibling path "handled" unless it needs no change; say what must be true on it. In a fix round, the finding's text and the goal it implies. A phase's steps, with their pass/fail checks. Any approach the orchestrator has in mind is labeled a suggestion, and the builder says so before building if it sees a problem with it.
- **Known context:** what the orchestrator already knows that changes how the work behaves or is checked: overrides and config, earlier review findings on the same code, and the test command the repo's gate really runs. Give each one's source; no new search for this. Reading a file grants no permission to edit it.
- **Editable scope:** the files or folders the builder may edit, tests included, and any consumers of a changed output it may also fix. Any other edit the work needs is reported, not made.
- **Protected:** every owner decision in the affected area by plan ID and in the owner’s words (e.g. “D1: keep the blurred held-back block”), and protected behavior and files, with protected tests named by file and line. Never weaken a test to pass. No scope creep, and no new dependencies unless the plan names them.
- **Checks:** the exact commands for the affected behavior, including the repo's gate test command; never the close. Run them in the foreground with a timeout long enough to finish, and never end a turn waiting on a background job: its completion notice goes to the orchestrator, not to the builder. Run test files through the repo's runner in parallel when it supports that (`--jobs` or equivalent); when a run stops early, the affected checks it left unrun are still the builder's: run them directly where practical. Report each command, its exit status and its result lines (counts and failures, plus the diagnostic on a failure), and any affected check not run.
- **Stop conditions:** stop if the brief removes, replaces or contradicts an owner decision in `plan.md` without saying the owner changed it. Before editing, compare the outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside the editable scope, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic): the builder proposes it and the orchestrator decides, preferring the simpler fix; a question of intent or scope goes to the architect. Putting an existing check on a sibling path of an owned file is not new decision logic.

**Callback contract.** Every stop condition above is a callback trigger, and it takes precedence over resolving a choice and moving on. Besides those, the builder comes back only when:
- the brief or plan does not determine a choice it must make;
- it needs to deviate from the brief or plan;
- a check has failed twice on the same step;
- it hits a scope or architecture decision;
- the work or phase is complete (the normal checkpoint).

Every callback carries a **recommended answer** so the orchestrator can reply in one line. Anything derivable from the brief, the plan or the repo, and not a stop condition: the builder resolves it and keeps moving.

**What every builder does.** It records deliberate choices in `log.md` only when the approved scope permits that write. Otherwise put those choices in the handback without creating or editing a log. Commit at every phase end, including only authorized build records before each review. It never pushes, opens a PR, merges, or runs reviews, grades or other models; the orchestrator runs those.

**The sibling check.** Before its last commit, the builder lists each check, guard, rule or output it added or changed. For each, it names every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it, and marks each: applied; not needed, with the reason; or not handled. It fixes what is inside the brief's scope and reports the rest. It does this once and puts the list in its report. Each "not handled" becomes a fix brief or a line in the report.

### The guided-phase loop (advisor on demand, not a micromanager)

The orchestrator plans in phases and advises when asked; the implementer works autonomously inside a phase. Feedback happens when the implementer NEEDS it, not on every step.

**Phase rule.** plan.md must name the phases and their pass/fail criteria. End a phase before later work builds on it (database changes, data passed between parts or shared code), whenever it touches riskPaths (sign-in, money, deleting data, migrations or security), or after over 400 changed lines since the last review. Everything else waits for the one review at the PR.

1. The orchestrator groups plan steps into **phases** (a coherent chunk with one checkpoint). Each phase goes to the implementer as a builder brief (the contract above).
2. The implementer proceeds through the phase on its own, running the deterministic checks (`verify.sh` / tests) after each step, as the brief's checks say.
3. It comes back only on the callback contract above, each callback with a recommended answer.
4. The orchestrator answers callbacks (the agent continues with its context intact), reviews the phase checkpoint against `plan.md` — right direction? bar still reachable? — then dispatches the next phase, or corrects course and re-issues this one. Callback frequency is itself a signal: three or more callbacks in one phase means the plan under-specified it — fix `plan.md` and re-issue rather than answering one-offs; zero callbacks through a genuinely complex phase means review that checkpoint harder, not lighter. A builder that goes idle without a callback or a phase-complete report is stalled: message it then, rather than waiting on it.
5. Give a fresh worker the plan and handoff at each phase boundary. For a callback or an unfinished phase, use its saved worker session when the route supports resume. Otherwise hand off the checkpoint using the same family and effort. Fixes use the active task owner and the same dispatch rules.

**Advisor consults.** Only during Understand/Shape before the plan, or for uncertain scope or architecture callbacks, the orchestrator sends its questions to the architect (itself at top level). The architect answers from intent, decisions and brief, or approves `/advisor` and supplies that context. Validate the answer, reply in one line and avoid duplicating Bounce. Builders use callbacks only.

The Bounce runs only for a plan of more than one PR, or when the architect asks for it; run it after the full plan is drafted. Run Grade only when required. The builder uses deterministic checks throughout implementation.

## Bounce and Grade

Before running Bounce, Grade or a recheck, read `gates.md` beside this SKILL.md.

Use headless read-only calls. Resolve the advisor for Bounce, and pick the judge only for a required Grade. Include original requirements, decisions, evidence, risk and stable criterion IDs. Require evidence for each verdict and preserve the JSON contract. Check exit status and identity before accepting a verdict. A failed gate is NOT RUN.

**Dispatch the recorded builder.** Set `BRIEF_FILE` to the brief or follow-up message and `PHASE_RESULT` to the checkpoint output. Take the first capable route:

1. An app delegate visible in the thread, any vendor, in its own worktree, on the recorded ID and effort.
2. **A native subagent** when the recorded model is this harness's own vendor: for a `claude-…` model, use a native Claude subagent on the recorded model and effort. Set both through the native agent controls or the agent's model and effort configuration. If the native controls cannot honor the recorded settings, surface that blocker.
3. **`ask-model --build`** for another vendor: a `gpt-…` or `gemini-…` model runs through `ask-model --family "$BUILDER" --build`, the same command shape for both, against the canonical worktree root. `ask-model --build` runs only those two (codex and agy); it refuses a `claude-…` model. Grants and resume differ by CLI, as in launch.md; agy also needs one `--allow-command` per test and commit command.

4. **Headless Claude CLI** when the seat lacks a native Claude subagent for a Claude-family builder. Follow the Codex build skill’s Claude CLI builder instructions, including scoped Bash rules, `ACS_BUILDER=1` and one build record.

There is no other launch. When none of these routes can run the recorded ID, report the configuration blocker. A failed, timed-out or out-of-quota `ask-model --build` or Claude CLI run is not "cannot run": it goes to the builder replacement procedure above.

**`ACS_BUILDER`.** Both the headless Claude CLI and `ask-model --build` run the builder with `ACS_BUILDER` set, under which review.mjs (all but `--gate`) and ask-model refuse to start. The app-delegate and native-subagent routes do not set it: on those routes the rule that builders never run reviews, grades or other models is enforced by the brief alone.

Before launching any builder, read `launch.md` beside this SKILL.md.

Record each phase once, including failed or interrupted work. Capture the builder worktree and starting HEAD before launch. Grant only the exact checks, staging and fixed commit commands from the brief. Never grant push, publish, review or another model. Verify the actual worktree and commits after every call.

After `ask-model --build`, inspect `build.git` for actual changes. On `build.answerMissing: true` (exit 4), never redispatch. Run the checks yourself and report from git and those checks.

Grok is a judgment lane: no route above runs it, so a recorded grok ID is the configuration blocker described under Dispatch.

### Record and close (orchestrator only)

For each review, attribute the work to the family that authored it. Log each phase author and include earlier authors in the review handoff when a replacement contributed. For a required Grade, compare vendors using the recorded builder's model ID, or the author's model for direct work. Set `REVIEW_SCRIPT` to `$HOME/.agent-config-studio/review-gate/review.mjs` even when skipping Grade. Set `PLAN_FILE` and `REVIEW_INTENT` from the task. For a task without a plan, omit the plan flag.

```bash
REVIEW_AUTHOR="$BUILDER" node "$REVIEW_SCRIPT" --plan "$PLAN_FILE" "$REVIEW_INTENT"
```

For a required Grade, save its JSON to `builds/<slug>/grade.json` and log it against the committed HEAD the grader saw. Commit fixes before the one failed-criterion recheck, then log its JSON. Phase records grant no coverage and stay open mid-build, including the last phase's review. Close once, at the tip.

For a Grade recorded before the tip review, use the normal order. The last phase's Grade gets a criteria close at the tip, after the tip review is recorded: its findings are `carried` to that review when it lists them as open findings.

If the trigger surfaces after review or fixes, run the required Grade against the current committed tip. A late Grade or recheck with findings requiring a carrier needs a later regular review that lists them. Use a remaining permitted review pass when available. If none remains, leave acceptance pending and take the exact disposition to the architect. Keep the existing pass limits. A fix check cannot carry those findings. When there are no findings requiring a carrier, follow the ordinary Grade close rules without creating a phase or rerunning review solely for Grade.

```bash
REVIEW_SCRIPT="$HOME/.agent-config-studio/review-gate/review.mjs"
node "$REVIEW_SCRIPT" --log-grade builds/<slug>/grade.json
node "$REVIEW_SCRIPT" --log-grade builds/<slug>/recheck.json --recheck-of <grade-id>
```

Skip the recheck command when there were no failed criteria. A recheck needs no close of its own. A criterion needs a recheck PASS to be fixed; a remaining FAIL is disputed, or deferred as criterion not met with a reason (rule 4), never waived on request. Use the code-review skill's status-file shape and resolution commands. The one close at the tip (`--close <grade-id> --status builds/<slug>/status.json --test-cmd "<lane command>"`) runs the tests for the branch's lane, even for a clean Grade. A configured verifyCmd is the fallback when no test command is passed; give --no-tests a reason when there are no tests. Its --summary output goes in the PR body.

**Pass limits.** One code review and one fix check after the fix round, at most two review passes per phase. A phase that also uses Grade has at most three passes. Recheck failed criteria once. A close accepts a fixed blocking or protected finding only when the fix check was asked about it and read its files. Follow code-review rule 3 for a HIGH introduced by the fix.

**Hand-off to the PR.** Give the finished tip to `/pr-review` with nothing closed. Complete any Grade criteria close at the tip. Finish acceptance before pushing.

The architect brings the operator any specific choice unresolved by existing sources.

## The four phases

Work in a folder for the task (e.g. `builds/<slug>/`). Files hold state so each pass re-reads them.

1. **Understand** (orchestrator + exploration subagents). If the idea rests on unknowns, explore: read the relevant code, list paths, find how it connects — conclusions come back, not file dumps. Write `context.md`. Show the driver a short summary and confirm the **one-sentence outcome** (Frame).
2. **Shape** (orchestrator drafts, the advisor role attacks when the Bounce runs). In `plan.md`, keep a Decisions section separate from agent defaults. Give each owner decision an ID and record the owner’s words or explicit approval. Optional examples, test data and brain dumps validate work when they arrive. Start buildable work without waiting for them. Draft `plan.md`: the outcome, named phases, the steps, and a checklist of acceptance criteria where **each criterion is checkable by a command, test, or observable behavior**, plus how each will be verified. For a plan of more than one PR, or when the architect asks, run the **Bounce** (gates.md) and fold its real gaps into the plan. Then show the driver the criteria to sharpen and approve (Bar).
3. **Build.** The builder implements against `plan.md`, runs deterministic checks (`verify.sh` or tests) in the foreground, and commits the phase. The owner verifies acceptance and runs Grade only when required. Browser QA is optional for browser-observable criteria. Give it the target URL, setup, and those criteria verbatim. State at handback whether it ran and what it established.
4. **Judge.** Give the driver the result, the per-criterion verdicts and evidence, and any unresolved or unverified items. Include the dedicated judge decision and reason and, when required, the Grade record, verdict, and grader. The driver judges against the approved bar.

## Hard rules

- Agents merge only through merge.mjs, which follows the review gate's merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button.

- **The verifier never edits.** Every gate call — Bounce and Grade — is read-only: an `ask-model` call, never with `--investigate`. The grader observes; it does not fix. Use `--sandbox workspace-write` when starting each fresh cross-vendor Codex builder session. Resume inherits that session’s sandbox for callbacks or unfinished work in the same phase.
- **The owner verifies acceptance.** For delegated work, the builder supplies evidence and the owner verifies it. A dedicated Grade uses a read-only judge outside the builder context.
- **Never delete, skip, weaken, or narrow tests or checks to make a criterion pass.** A gamed check is a failed build, not a passed one. If a check seems wrong, the builder reports it to its owner and never loosens it; the owner decides under the working agreement's test-change rule, a question of intent or scope goes to the architect (a stop condition of the brief), and an approved test change needs the operator's approval only when the repo's instructions or the brief protect that test.
- **Deterministic checks first, the gate model second.** The builder loops against fast local checks; the gate model is the reasoned check on top, called sparingly to control cost.
- **A FAIL from Grade is not optional.** Either fix it, or surface to the driver why the criterion is wrong. Do not silently accept a FAIL; after its one recheck it may only be deferred as criterion not met.
- **Builders commit at every phase end; never push or open a PR.** The orchestrator pushes and opens the PR with the review summary. Builders never run reviews, grades or other models themselves.

## Stop condition

Finish when acceptance criteria are resolved with evidence, applicable checks and review are complete, and the driver has the result to judge. When Grade is required, include its verdict and record and complete its close at the tip, subject to the pending disposition above. After the permitted fix check, apply the pass limits above. Put any criterion deferred after its Grade recheck at the top of the PR body.

## Review policy

The review rules live in the code-review skill's "Review policy (rules 1–11)"; this skill keeps no copy. Every "rule N" in this skill means that rule there.

The script derives severity from scores; scores cannot be changed in triage. Fix HIGH first, then MEDIUM; LOW is filed. Unscored findings block. Use `node <review.mjs> --rubric` and `~/.agent-config-studio/review-gate/calibration.md`, then `node <review.mjs> --calibrate` to check the reference cases. Filed findings (unprotected risk ≤ 10, or protected with likelihood 1) need no close status and may be fixed when the operator picks them; missing or invalid scores never file a finding. Grade criterion FAILs are never filed.

Every PR body must include a section titled exactly **Deferred findings**, using the deferred and filed findings in --summary with their scores (`none` for an empty closed review, `No review record.` when absent). Include the reviewer and security lines, unmet criteria and the paths of changed existing tests. When chasing a bug, first check `node <review.mjs> --deferred` and merged PR descriptions with `gh pr list --state merged --search "Deferred findings in:body"`. `--deferred` lists this repo by repoId, newest first. Add `--all` for every repo. The trigger is the input or call path named in the issue.
