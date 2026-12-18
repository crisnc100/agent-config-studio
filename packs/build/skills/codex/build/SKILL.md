---
name: build
description: "Build through Frame, Bar, and Judge. Choose direct work, a lightweight builder call, or planned phases. The owner verifies acceptance every time. Use a dedicated Grade only when a trigger applies. Applicable review and human approvals still run."
---

# build — Frame, Bar, Judge (Codex seat edition)

The driver confirms the outcome (**Frame**), approves the acceptance criteria (**Bar**), and judges the result (**Judge**). The owner verifies acceptance and coordinates any builder and independent checks.

The Grade and the close use the review gate's installed runtime (the review-gate pack), `~/.agent-config-studio/review-gate/review.mjs`, never a copy in the checkout, which is the branch's own code and could write false review evidence.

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

## Who runs each stage

Families come from the ACS roles (`model-id --role <role>`); the CLI follows the model id's prefix: `claude-…` → `claude`, `gpt-…` → `codex`, `grok-…` → `grok`, `gemini-…` → `agy`.

| Stage | Runner | How |
|---|---|---|
| Understand | codex (this seat) | read the code, map it, write `context.md` — conclusions, not dumps |
| Shape: draft plan + bar | codex | native |
| Shape: **Bounce** (attack the plan; a plan of more than one PR, or when the architect asks) | the `advisor` role's family, read-only | gate commands below |
| Build | the family recorded for this task | the phase loop below |
| **Grade** (when required, verify vs bar) | a `judge` role family, read-only, picked by `model-id --pick judge` | gate commands below |
| Judge | the driver | yes/no against the bar |

**Grader pick for a required Grade.** Cross-vendor checks follow the review gate's crossFamily setting (default prefer: another vendor when available, never a blocker; the run names who checked and why). Read it once with the gate commands below (`CROSS_FAMILY`). With `prefer`, `model-id --pick judge --json --author "$BUILDER"` walks the `judge` role in order: the first member on a vendor other than the builder's that is not out of usage. When no other vendor is usable it takes the builder's vendor at once (`sameVendor: true`; its `why` says so); when every member is out of usage, the first member. With `off`, the pick has no `--author` and takes the first usable member. The pick always excludes this build's orchestrator: a family never grades work it orchestrated. Never wait on a grader: if the picked one cannot run, pick once more without it and grade with that. Say in the handoff which one ran and, when `sameVendor` is true, the pick's `why`. If no gate can run at all, the gate is **NOT RUN** — report it that way, never as a pass. Only builder-role families build. A judgment role neither grants nor removes builder eligibility.

## Choose the builder once per task

First read the task's plan and latest handoff. If either has a builder record, load the current record into `BUILDER_RECORD` before routing any phase, fix or resume. A fresh worker still uses the same family and effort. An explicit operator change or a recorded replacement updates that record.

For a new task, an operator-named member of the configured builder lineup wins (`/build <family> [effort]` or plain English). An explicit name follows the direct-family pause behavior. Otherwise use the configured picker once. At Frame, set `NEW_VISUAL_DESIGN=true` only if the task needs genuinely new frontend visual direction. Frontend logic, implementation of a settled design, backend and database work use the regular strategy. When the task-fit strategy is configured, set `TASK_SUMMARY` to the absolute path of a short regular file with the objective and constraints, using the existing build materials.

The commands use Bash or zsh and jq. If jq is unavailable, run the same resolver commands and read their JSON directly. Set `NAMED_BUILDER` and `NAMED_EFFORT` only from the operator's explicit request. Initialize `EXCLUDED=()` for a new task or fill it with the recorded family exclusions for a replacement. When the builder role's note in ACS says a family never builds under its own orchestration and that family is orchestrating this build, add it to `EXCLUDED` before the pick; the loop below passes every entry as `--exclude`. Leave `BUILDER_RECORD` empty only when choosing a new owner. Run the selection and record checks in the same shell.

```bash
builder_lineup_state() {
  local role_report
  role_report=$(model-id --roles --json || true)
  jq -er --arg family "$1" '.roles.builder |
    if ((.use // []) | index($family)) != null then "active"
    elif ([.skipped[]?.family] | index($family)) != null then "paused"
    else empty end' <<< "$role_report"
}

if [ -z "${BUILDER_RECORD:-}" ]; then
  if [ -n "${NAMED_BUILDER:-}" ]; then
    BUILDER=$NAMED_BUILDER
    if ! builder_lineup_state "$BUILDER" >/dev/null; then
      printf '%s\n' 'Choose a member of the configured builder lineup in ACS → Models → Roles.' >&2
      exit 2
    fi
    BUILDER_ID=$(model-id "$BUILDER" || echo "MODEL-ID-UNRESOLVED-$BUILDER")
    case "$BUILDER_ID" in MODEL-ID-UNRESOLVED-*|'') exit 2 ;; esac
    EFFORT=${NAMED_EFFORT:-}
    [ -n "$EFFORT" ] || EFFORT=$(model-id --effort "$BUILDER" --role builder --no-alt || exit 2) || exit 2
    BUILDER_RECORD=$(jq -nc --arg family "$BUILDER" --arg id "$BUILDER_ID" --arg effort "$EFFORT" \
      '{family:$family,id:$id,effort:$effort,mode:"explicit",reason:"operator named this builder",operatorNamed:true}')
  else
    PICK_ARGS=(--pick builder --json)
    [ "${NEW_VISUAL_DESIGN:-}" != true ] || PICK_ARGS+=(--design)
    [ -z "${TASK_SUMMARY:-}" ] || PICK_ARGS+=(--task-file "$TASK_SUMMARY")
    for EXCLUDED_FAMILY in ${EXCLUDED[@]+"${EXCLUDED[@]}"}; do
      PICK_ARGS+=(--exclude "$EXCLUDED_FAMILY")
    done
    PICK_STATUS=0
    PICK=$(model-id "${PICK_ARGS[@]}" || exit "$?") || PICK_STATUS=$?
    if ! jq -e '.role == "builder"' >/dev/null 2>&1 <<< "$PICK"; then
      printf '%s\n' 'Builder picker unavailable. Run acs install-model-id.' >&2
      exit 2
    fi
    if [ "$PICK_STATUS" -ne 0 ]; then
      printf '%s\n' "$PICK" >&2
      exit "$PICK_STATUS"
    fi
    BUILDER_RECORD=$(jq -c '. + {operatorNamed:false}' <<< "$PICK")
  fi
fi
```

When choosing an owner, apply the operator's requested effort when it applies to that family. Otherwise follow any existing seat rule for that family, such as a medium/xhigh choice. Use the picker's effort when no override applies. If applying an override, put it in `EFFORT_OVERRIDE` and update the record before saving it.

```bash
BUILDER_RECORD=$(jq -ce --arg effort "$EFFORT_OVERRIDE" '. + {effort:$effort,effortOverride:$effort}' <<< "$BUILDER_RECORD") || exit 2
```

Save the JSON from `BUILDER_RECORD` in `plan.md` or the existing handoff. It records the family, model ID, effective effort, mode, reason and `operatorNamed`. Keep the Frame decision and cumulative exclusions there as well. In lightweight mode use the existing task brief or handoff. Before dispatch or review attribution, check the record against the currently configured lineup and registry. The membership check includes paused members and excludes the second opinion. Keep the saved effective effort even when it is empty. A failed record check stops routing until the orchestrator reconciles it with the task handoff and configuration.

```bash
BUILDER=$(jq -er '.family | strings | select(length > 0)' <<< "$BUILDER_RECORD") || exit 2
BUILDER_ID=$(jq -er '.id | strings | select(length > 0)' <<< "$BUILDER_RECORD") || exit 2
if ! BUILDER_LINEUP_STATE=$(builder_lineup_state "$BUILDER"); then
  printf '%s\n' 'Recorded builder is outside the configured builder lineup.' >&2
  exit 2
fi
if ! CURRENT_BUILDER_ID=$(model-id "$BUILDER" || exit 2) ||
   ! jq -e --arg family "$BUILDER" --arg id "$CURRENT_BUILDER_ID" '.family == $family and .id == $id' >/dev/null <<< "$BUILDER_RECORD"; then
  printf '%s\n' 'Recorded builder family or model ID does not match the current registry.' >&2
  exit 2
fi
if ! EFFORT=$(jq -er '.effort | select(IN("", "low", "medium", "high", "xhigh", "max"))' <<< "$BUILDER_RECORD"); then
  printf '%s\n' 'Recorded builder effort is invalid.' >&2
  exit 2
fi
if ! OPERATOR_NAMED=$(jq -er 'select(.operatorNamed == (.mode == "explicit")) | .operatorNamed | booleans | tostring' <<< "$BUILDER_RECORD"); then
  printf '%s\n' 'Recorded builder selection is invalid.' >&2
  exit 2
fi
```

Before dispatching a worker, check the recorded owner's availability. When an automatic owner is confirmed paused, use the replacement procedure below. For a named override, confirm the explicit request from the task context. Review attribution uses the checked owner record even if that family has since been paused.

```bash
if [ "$BUILDER_LINEUP_STATE" = paused ] && [ "$OPERATOR_NAMED" = false ]; then
  printf '%s\n' 'Recorded automatic builder is paused. Follow the recorded replacement procedure.' >&2
  exit 2
fi
```

Log a confirmed pause, quota limit or startup failure before replacing a builder. Check the tool's diagnostics and the worktree. Generic errors, timeouts and cancellation can leave edits. Hand off completed commits, checks and results, remaining work and any partial changes (including untracked files) before dispatching a replacement. Preserve earlier exclusions, add the failed family with the evidence, clear the current record and named-family input for the new pick, and use every exclusion with the original Frame decision. Save the replacement record and report the change. Each failed family is tried at most once in the automatic replacement chain. When the picker reports no eligible builder, show its reasons and stop that chain.

When output misses the bar, check the brief first. Fix any gap and re-issue it to the same family. If the brief was adequate, automatically redo the work with another eligible builder-role family. Carry forward the handoff and record the reason for the switch. Honor an explicit operator constraint to use only the named family. If the second builder also misses the criterion, surface the scope issue to the operator.

## The builder brief

Use this contract for every message assigning work to a new or running builder, including lightweight calls, first briefs, phase briefs, fix rounds, follow-up and polish messages, and resume handoffs. The builder has no other context, so the brief is self-contained and has these six parts. Read `model-id --flavor <family>` for the recorded builder before writing it.

- **DONE MEANS:** the observable outputs on every relevant path, early returns included, never only a purpose. Name exactly what the check measures, and the source of truth for any exception. Never call a sibling path "handled" unless it needs no change; say what must be true on it. In a fix round, the finding's text and the goal it implies. A phase's steps go here with their pass/fail checks. Any approach the orchestrator has in mind is labeled a suggestion, and the builder says so before building if it sees a problem with it.
- **READ FIRST:** what the orchestrator already knows that changes how the work behaves or is checked: overrides and config, earlier review findings on the same code, and the test command the repo's gate really runs. One line each, with its source; no new search for this. Reading a file grants no permission to edit it.
- **OWNS:** the files or folders the builder may edit, tests included, and any consumers of a changed output it may also fix. Any other edit the work needs is reported, not made.
- **MUST NOT TOUCH:** List every owner decision in the affected area by plan ID and in the owner’s words (e.g. “D1: keep the blurred held-back block”). Include protected behavior and files, with protected tests named by file and line. Never weaken a test to pass. No scope creep, and no new dependencies unless the plan names them.
- **CHECKS:** the exact commands for the affected behavior, including the repo's gate test command; never the close. Run them in the foreground with a timeout long enough to finish, and never end a turn waiting on a background job: its completion notice goes to the orchestrator, not to the builder. Run test files through the repo's runner in parallel when it supports that (a `--jobs` flag or equivalent), not one file at a time. Report each command, its exit status and its result lines (counts and failures, plus the diagnostic on a failure).
- **STOP:** Stop if the brief removes, replaces or contradicts an owner decision in `plan.md` without saying the owner changed it. Before editing, compare the outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic): the builder proposes it and the orchestrator decides, preferring the simpler fix; a question of intent or scope goes to the architect. Putting an existing check on a sibling path of an owned file is not new decision logic.

**Callback contract.** Every STOP condition above is a callback trigger, and it takes precedence over resolving a choice and moving on. Besides those, the builder comes back only when:
- the brief or plan does not determine a choice it must make;
- it needs to deviate from the brief or plan;
- a check has failed twice on the same step;
- it hits a scope or architecture decision;
- the work or phase is complete (the normal checkpoint).

Every callback carries a **recommended answer** so the orchestrator can reply in one line. Anything derivable from the brief, the plan or the repo, and not a STOP condition: the builder resolves it and keeps moving.

**What every builder does.** It records deliberate choices in `log.md`, and commits at every phase end, including the build folder before each review. It never pushes, opens a PR, merges, or runs reviews, grades or other models; the orchestrator runs those.

**The sibling check**, word for word, at the end of every brief:

> Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

Each "not handled" becomes a fix brief or a line in the report.

## Dispatch the recorded builder

This is the one place a builder is launched. Give each worker its builder brief (the contract above, written after reading `model-id --flavor "$BUILDER"`) and point `BRIEF_FILE` at that complete brief. The worker runs its checks and commits the phase. On every route below, the builder never pushes, opens a PR, merges, or runs reviews, grades or other models; the orchestrator handles those. A new phase uses a fresh worker with the plan and handoff. For a callback or an unfinished phase, use its saved worker session when the route supports resume. Otherwise hand off the checkpoint using the same family and effort. Fixes use the active task owner and the same dispatch rules. Take the first route that can run the recorded family:

1. **An app delegate shown in the thread.** When the app running this session offers a delegate it shows in the thread (any vendor, in its own worktree), launch the recorded family there with the recorded model ID and effort. The operator can watch and answer it there.
2. **A native subagent** when the recorded model is this harness's own vendor: for a `gpt-…` model, use a native Codex subagent on the recorded model and effort. Select those explicitly in the native agent controls and give the worker the self-contained brief. Use fresh context if required to set model and effort. If the native controls cannot honor the recorded settings, surface that blocker.
3. **`ask-model --build`** for a `gemini-…` model: `ask-model --family "$BUILDER" --build` (Antigravity builder, below), which also needs one `--allow-command` per test and commit command. `ask-model --build` runs only codex and agy builders; it refuses a `claude-…` model.
4. **The headless Claude CLI**, the fallback for a family `ask-model --build` cannot run: a `claude-…` model, with the exact command, `CLAUDE_BASH_RULES` and fixed commit message below (Claude CLI builder). Leave `CLAUDE_SESSION_ID` unset for a fresh worker. On a callback or resume, use the `session_id` identified in that worker's JSON result. Run it as a tracked background task or in the foreground, never as a detached job; the command already closes stdin.

There is no other launch. When none of these routes can run the recorded ID, report the configuration blocker. A failed, timed-out or out-of-quota `ask-model --build` (or Claude CLI run) is not "cannot run": it goes to the builder replacement procedure above.

**`ACS_BUILDER`.** Both the headless Claude CLI and `ask-model --build` run the builder with `ACS_BUILDER` set, under which review.mjs (all but `--gate`) and ask-model refuse to start. The app-delegate and native-subagent routes do not set it: on those routes the rule that builders never run reviews, grades or other models is enforced by the brief alone.

**Build log on every route.** Every started `ask-model --build` appends its own line to `build-log.jsonl`. The other routes (app delegate, native subagent, the Claude CLI) record the phase with the command below, run after the phase ends with `OUTCOME` set to `completed`, `failed`, or `interrupted`. It runs no model and appends `route: "native-subagent"` to `build-log.jsonl` beside the review log; the route label reads `native-subagent` for the other routes too.

- A builder that shares the orchestrator's worktree: capture `HEAD_BEFORE=$(git rev-parse HEAD)` before launching the phase and leave `BUILD_CWD` unset; the block fills it with the current worktree.
- A builder in its own worktree (an app delegate, or any route that does not share the orchestrator's checkout): set `BUILD_CWD` to that worktree's canonical path (`BUILD_CWD=$(cd <its worktree> && pwd -P)`) and `HEAD_BEFORE` to the commit it starts from, read with `HEAD_BEFORE=$(git -C "$BUILD_CWD" rev-parse HEAD)` once the worktree exists and before the builder commits.

```bash
BUILD_CWD=${BUILD_CWD:-$(git rev-parse --show-toplevel)} || exit 2
BUILD_CWD=$(cd "$BUILD_CWD" && pwd -P) || exit 2
ask-model --record-build --family "$BUILDER" --cwd "$BUILD_CWD" --head-before "$HEAD_BEFORE" --prompt-file "$BRIEF_FILE" --effort "$EFFORT" --outcome "$OUTCOME"
```

**Claude CLI builder.** Capture HEAD_BEFORE as above. Run both blocks in the same shell and record the outcome once, even on failure. For a `claude-…` model (route 4), the orchestrator writes the exact validation, staging and commit commands in the brief. Add a `Bash(...)` rule for each command in `CLAUDE_BASH_RULES` before launching the worker. Specify the staging paths and use a fixed commit message. For example, a fixture phase that edits `outcome.txt` could use these rules.

```bash
CLAUDE_BASH_RULES=(
  'Bash(node --test phase.test.mjs)'
  'Bash(git add -- outcome.txt)'
  'Bash(git commit -m builder-permission-smoke)'
)
```

Use only the phase's commands. If a command needs variable arguments, scope its rule to the known command prefix with a trailing space and `*`. Keep the test runner, staging paths and commit command specific to the brief.

```bash
if [ "${#CLAUDE_BASH_RULES[@]}" -eq 0 ]; then
  printf '%s\n' 'Set the headless builder Bash rules from the phase brief.' >&2
  exit 2
fi
EFFORT_FLAG=()
[ -z "$EFFORT" ] || EFFORT_FLAG=(--effort "$EFFORT")
SESSION_FLAG=()
[ -z "${CLAUDE_SESSION_ID:-}" ] || SESSION_FLAG=(--resume "$CLAUDE_SESSION_ID")
# Bash 3 treats empty arrays as unset under nounset.
rc=0
(
export ACS_BUILDER=1
claude -p "$(cat "$BRIEF_FILE")" --model "$BUILDER_ID" ${EFFORT_FLAG[@]+"${EFFORT_FLAG[@]}"} ${SESSION_FLAG[@]+"${SESSION_FLAG[@]}"} --allowedTools "${CLAUDE_BASH_RULES[@]}" --permission-mode acceptEdits --strict-mcp-config --mcp-config '{"mcpServers":{}}' --output-format json </dev/null
) || rc=$?
```

Record the Claude CLI result outside the guarded subshell so the orchestrator can write the build log.

```bash
BUILD_CWD=$(git rev-parse --show-toplevel) || exit 2
BUILD_CWD=$(cd "$BUILD_CWD" && pwd -P) || exit 2
case "$rc" in
  0) OUTCOME=completed ;;
  130|143) OUTCOME=interrupted ;;
  *) OUTCOME=failed ;;
esac
ask-model --record-build --family "$BUILDER" --cwd "$BUILD_CWD" --head-before "$HEAD_BEFORE" --prompt-file "$BRIEF_FILE" --effort "$EFFORT" --outcome "$OUTCOME" || exit 2
exit "$rc"
```

**Antigravity builder.** For a `gemini-…` model, run the recorded family and effort through the native builder wrapper. Normal agy permissions can refuse a test or git command, and any refusal fails the build. Before each launch, set `ALLOWED_COMMANDS` to the commands that phase's brief tells the builder to run, written exactly as the brief has them: its checks, the staging command and the one commit line. Each string becomes an `--allow-command`, a session rule for that string. `ALLOWED_COMMANDS=()` grants none.

```bash
ALLOWED_COMMANDS=(
  'node --test tests/phase.test.mjs'
  'git add -A'
  'git commit -m "Phase 1: parse the config file"'
)
```

Write the strings yourself from the brief; never derive them from a prompt, a model's output or a project file such as package.json. Never grant a push, a publish, a review or another model's CLI. The brief dictates one fixed one-line commit message, and the commit string matches it character for character. Strings use only letters, digits, spaces and `_ - . / : = @ , + " '`, at most 16 of them, up to 512 characters each; anything else exits 64 before agy starts. The builder sees the strings verbatim; a command it changes may still be refused.

```bash
WORKTREE=$(git rev-parse --show-toplevel) || exit 2
WORKTREE=$(cd "$WORKTREE" && pwd -P) || exit 2
ALLOW_FLAGS=()
for granted in ${ALLOWED_COMMANDS[@]+"${ALLOWED_COMMANDS[@]}"}; do ALLOW_FLAGS+=(--allow-command "$granted"); done
ask-model --family "$BUILDER" --build --cwd "$WORKTREE" --effort "$EFFORT" --prompt-file "$BRIEF_FILE" ${ALLOW_FLAGS[@]+"${ALLOW_FLAGS[@]}"} --json
```

A successful call exits 0 with `build.execution: "native"`, `build.completed: true` and `served.verified: false`. It uses normal agy permissions. Inspect the actual worktree and commits after a call. A failed call can leave edits. Record the dispatched family as the builder and report the served model as unverified.

**What an `ask-model --build` result shows.** Once the builder has started, the JSON carries `build.git`, read from git alone: `headBefore`, `headAfter`, `commits` (sha and subject), the `files` those commits changed, `dirty` and the `uncommitted` paths. `build.completed` is true only on exit 0. `build.answerMissing: true` (exit 4) means the builder finished its turn and its final answer was empty: do not re-dispatch. Read `build.git`, run the phase's checks yourself, and report from those; git cannot say whether the builder ran its tests. Every started `ask-model --build` also appends one JSON line to `build-log.jsonl` beside the review log. The builder runs with `ACS_BUILDER` set, under which review.mjs (all but `--gate`) and ask-model refuse to start.

Grok is a judgment lane: no route above runs it, so a recorded grok ID is the configuration blocker described under Dispatch.

## The four phases (state in `builds/<slug>/`, re-read each pass)

plan.md must name the phases and their pass/fail criteria. End a phase before later work builds on it (database changes, data passed between parts or shared code), whenever it touches riskPaths (sign-in, money, deleting data, migrations or security), or after over 400 changed lines since the last review. Everything else waits for the one review at the PR. Builders commit the code and build folder before each review; they never push, open a PR, or run reviews, grades or other models themselves. The orchestrator runs the checks below.

1. **Understand.** If the idea rests on unknowns, explore the code and write `context.md`. Show the driver a short summary; confirm the one-sentence outcome (**Frame**).
2. **Shape.** In `plan.md`, keep a Decisions section separate from agent defaults. Give each owner decision an ID and record the owner’s words or explicit approval. Optional examples, test data and brain dumps validate work when they arrive. Start buildable work without waiting for them. Draft `plan.md`: the outcome, named phases, the steps, and acceptance criteria where **every criterion is checkable by a command, test, or observable behavior**. For a plan of more than one PR, or when the architect asks, run the **Bounce** (below) and fold its real gaps in. Then show the driver the criteria to sharpen and approve (**Bar**). This is the highest-leverage moment.
3. **Build.** The builder implements against `plan.md`, runs deterministic checks (`verify.sh` or tests) in the foreground, records decisions in `log.md`, and commits the phase and build folder. The owner verifies acceptance and runs Grade only when required. Browser QA is optional for browser-observable criteria. Give it the target URL, setup, and those criteria verbatim. State at handback whether it ran and what it established.
4. **Judge.** Give the driver the result, the per-criterion verdicts and evidence, and any unresolved or unverified items. Include the dedicated judge decision and reason and, when required, the Grade record, verdict, and grader. The driver judges against the approved bar.

The Bounce runs only for a plan of more than one PR, or when the architect asks for it. **Advisor consults (orchestrator only).** At Understand/Shape while scope is still being set, or when a builder callback raises a scope/architecture call the orchestrator is unsure of, the orchestrator sends its questions to the architect, who answers them from the operator's intent, decisions and the brief, or approves the `/advisor` call and adds that intent and those decisions to the advisor's brief. When no architect exists (this session is the top level), the orchestrator is the architect. Builders never invoke /advisor; their route is the callback contract.

## The gate commands (read-only, always)

Set `GATE` to the gate being run. Use `grade` only when the dedicated judge is required. Point `PROMPT_FILE` at its prompt; the Bounce resolves the `advisor` role, the Grade picks its grader below.
```bash
GATE=bounce                                     # the Bounce; GATE=grade for the Grade
[ "$GATE" = grade ] || eval "$(model-id --role advisor || echo 'echo "model-id failed: run acs install-model-id (see the Agent Config Studio README)" >&2; exit 1')"
PROMPT_FILE="builds/<slug>/$GATE-prompt.md"     # bounce-prompt.md or grade-prompt.md: each gate reads its own
```
The Grade's cross-vendor setting, read once before the Grade:
```bash
REVIEW_SCRIPT="$HOME/.agent-config-studio/review-gate/review.mjs"
# prefer unless the runtime supports --cross-family and answers prefer or off: a runtime too old for --supports runs a
# review on an unknown flag, so it is never asked.
CROSS_FAMILY=prefer
if grep -q -- --supports "$REVIEW_SCRIPT" 2>/dev/null && node "$REVIEW_SCRIPT" --supports --cross-family 2>/dev/null; then
  ANSWER=$(node "$REVIEW_SCRIPT" --cross-family 2>/dev/null)
  case "$ANSWER" in prefer|off) CROSS_FAMILY=$ANSWER ;; esac
fi
```

Write the gate's prompt to `$PROMPT_FILE` and run only its matching command in a fresh, read-only session with no MCP. Before writing the Bounce prompt, read `model-id --flavor "$family"` for the advisor family resolved above.
```bash
ask-model --role advisor --prompt-file "$PROMPT_FILE"     # GATE=bounce
```
GATE=grade: pick the grader, write its prompt, then ask it. Set `ORCHESTRATOR` to the family running this build: a family never grades work it orchestrated, so the pick always excludes it. Write the Grade prompt to `$PROMPT_FILE` with the contract's `<resolved grader family>` and `<resolved model id>` left in; `pick_grader` fills them from its pick into the prompt that grader reads, and a replacement pick writes its own. After each pick, a replacement included, read `model-id --flavor "$family"` before that grader's `$GRADE_PROMPT` is used.
```bash
PICK_ARGS=(--pick judge --json)
PICK_ARGS+=(--exclude "${ORCHESTRATOR:?set ORCHESTRATOR to the family running this build}")
[ "$CROSS_FAMILY" = off ] || PICK_ARGS+=(--author "$BUILDER")
pick_grader() {
  GRADER=$(model-id "${PICK_ARGS[@]}" "$@" || exit 2) || { printf '%s\n' 'No grader: fix the judge role in ACS → Models → Roles, or run acs install-model-id.' >&2; return 2; }
  family=$(jq -er '.family | strings | select(length > 0)' <<< "$GRADER") || return 2
  id=$(jq -er '.id | strings | select(length > 0)' <<< "$GRADER") || return 2
  GRADE_PROMPT="${PROMPT_FILE%.md}.$family.md"
  sed -e "s|<resolved grader family>|$family|g" -e "s|<resolved model id>|$id|g" "$PROMPT_FILE" > "$GRADE_PROMPT"
}
pick_grader || exit 2
rc=0
ask-model --family "$family" --effort-from judge --prompt-file "$GRADE_PROMPT" --schema "${CODEX_HOME:-$HOME/.codex}/skills/build/grade.schema.json" || rc=$?   # its effort in the judge role, else its flavor's
if [ "$rc" = 3 ] || [ "$rc" = 4 ]; then
  pick_grader --exclude "$family" || exit 2
  rc=0
  ask-model --family "$family" --effort-from judge --prompt-file "$GRADE_PROMPT" --schema "${CODEX_HOME:-$HOME/.codex}/skills/build/grade.schema.json" || rc=$?
fi
exit "$rc"
```
ask-model picks the CLI from the model id and checks the answering model where the CLI reports one. A role or family
that does not resolve exits 64: stop and fix the role in ACS → Models → Roles rather than running something else.
The block exits with `$rc`, the last ask's exit code; branch on that exit status, since a later shell call cannot read `$rc`. On 3 (the grader's CLI is not installed) or 4 (the call failed) the block has
already picked once more with `--exclude "$family"` and asked that grader with its own prompt; say which ran. If that
one fails too, the Grade is NOT RUN.

**Bounce prompt** (critique a plan, no code yet): "Read plan.md and context.md in this folder. You are an adversarial reviewer with no attachment to this plan. Attack it: what's missing, what will break, what edge cases and failure modes did the author miss, where is the acceptance bar too weak to catch a bad build? Be concrete. List the gaps and why each matters; do not rewrite the plan."

**Grade prompt.** Include the original requirements, relevant decisions, current evidence, and precise risk. Supply the approved criteria from the plan, brief, or inline bar with stable IDs. Ask the judge to read the committed result and return PASS or FAIL for each criterion with specific evidence. Missing proof fails. Ask for any real bugs outside the criteria. Ask for exactly one JSON object. Append the JSON output contract verbatim to each Grade and recheck prompt; the Grade command fills in the grader family and model id from its pick.

```json
{"family":"<resolved grader family>","model":"<resolved model id>","criteria":[{"id":"<criterion id>","criterion":"<exact criterion text>","verdict":"PASS","evidence":"<file:line or test evidence>"}],"findings":[{"likelihood":5,"impact":5,"protected":false,"trigger":"<concrete normal-use input, command or call path>","issue":"<real bug outside the criteria>","file":"<path>","line":"<line>","evidence":"<evidence>"}]}
```

family, model and non-empty criteria are required. Optional top-level keys: vendor (codex, claude or grok), effort and findings; vendor is derived from the model id when absent. Omit findings or use [] for no extra bugs; file and line are optional. Every criterion and finding requires evidence. Only PASS or FAIL verdicts. Finding scores are likelihood/impact integers 1–10, protected boolean and nonempty trigger; optional severity is ignored comparison text. Missing or invalid scores are unscored and block as MEDIUM, without a grader re-ask; no unknown keys and no quotes to locate. Keep criterion ids and text unchanged in a recheck and include only original FAIL criteria. New recheck findings are scored with the same rubric and their severity is derived. Save the returned JSON, including evidence for every criterion.

**Branch on ask-model's exit code, and never pipe the call** — piping the output masks a failure as exit 0. 0 is the verdict; 2 means another model answered (not a gate result); 3 means the gate's CLI is not installed (use the other judgment family at once); 4 means the call failed. A call that never reached the API fails with `API Error: Unable to connect to API (ENOTFOUND)` on stderr, which means Codex's sandbox denied it network (`network_access` under `[sandbox_workspace_write]` in `~/.codex/config.toml`, or run the call escalated). That is a gate that **did not run**: fix it, use the other judgment family, or report NOT RUN — never report it as a pass.

## Record and close (orchestrator only)

For each review, attribute the work to the family that authored it. Log each phase author and include earlier authors in the review handoff when a replacement contributed. For a required Grade, compare vendors using the recorded builder's model ID, or the author's model for direct work. Use the installed review runtime and the review skill's normal flags. Set `REVIEW_SCRIPT` to the installed path above independently of Grade. Set `PLAN_FILE` and `REVIEW_INTENT` from the task. For a task without a plan, omit the plan flag.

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

Skip recheck when there were no failed criteria. It needs no close of its own. A criterion needs a recheck PASS to be fixed; a remaining FAIL is disputed, or deferred as criterion not met with a reason (rule 4), never waived on request. Use the code-review skill's status-file shape and resolution commands. The one close at the tip (`--close <grade-id> --status builds/<slug>/status.json`) runs the tests for the branch's lane, even for a clean Grade: LOW and MEDIUM close with targeted tests (`--test-cmd "<targeted command>"`); HIGH closes with the test command CI runs when it finishes locally in about 15 minutes without Docker, otherwise with targeted tests and CI running the rest. At HIGH the close records the operator's `fullSuite` setting or "not configured". A configured verifyCmd is the fallback when no test command is passed; give --no-tests a reason when there are no tests. Its --summary output goes in the PR body.

**Pass limits.** One code review per phase and one fix check after the one fix round, for at most two review passes per phase. A phase that also uses Grade has at most three passes (Grade, code review, fix check). Recheck failed Grade criteria once. A close accepts a fixed blocking or protected finding only when the fix check was asked about it and read its files. Defer fix-check findings with a reason. Only a HIGH introduced by the fix gets one more look under code-review rule 3. Stop at those limits.

**Hand-off to the PR.** Hand the finished tip to `/pr-review` with nothing closed. The orchestrator calls the optional context pass before review. The code review and any security pass required by `security.run` share one record. Follow with the one fix round, a fix check if fixes were committed, and the normal close at the tip. When Grade ran, complete its criteria close at the tip and carry findings as described above. Finish acceptance before push and the PR description.

## Hard rules

- The verifier never edits — all gate calls are read-only.
- The grader is never the author's context. Cross-vendor per crossFamily (the grader pick above); a same-vendor grader is allowed and named in the handoff with the pick's `why`; if no gate can run, it is NOT RUN.
- Never delete, skip, weaken, or narrow a test to make a criterion pass. A gamed check is a failed build. If a check seems wrong, the builder reports it to its owner and never loosens it; the owner decides under the working agreement's test-change rule, a question of intent or scope goes to the architect (the brief's STOP), and an approved test change needs the operator's approval only when the repo's instructions or the brief protect that test.
- A FAIL from Grade is not optional: fix it, or surface to the driver why the criterion is wrong.
- Builders commit at every phase end; never push or open a PR. The orchestrator pushes and opens the PR with the review summary. Agents merge only through merge.mjs, which follows the review gate's merge policy (default off: the operator merges). Never gh pr merge, auto-merge or the merge button. Builders never run reviews, grades or other models themselves.

## Stop condition

Finish when acceptance criteria are resolved with evidence, applicable checks and review are complete, and the driver has the result to judge. When Grade is required, include its verdict and record and complete its close at the tip, subject to the pending disposition above. After the permitted fix check, apply the pass limits above. Put any criterion deferred after its Grade recheck at the top of the PR body.

## Review policy

The review rules live in the code-review skill's "Review policy (rules 1–11)"; this skill keeps no copy. Every "rule N" in this skill means that rule there.

Every PR body must include a section titled exactly **Deferred findings**, using the deferred and filed findings in --summary (or `none` when empty). When chasing a bug, first check `node <review.mjs> --deferred` and merged PR descriptions with `gh pr list --state merged --search "Deferred findings in:body"`. <review.mjs> is the installed `~/.agent-config-studio/review-gate/review.mjs`. `--deferred` lists this repo by repoId, newest first; add `--all` for every repo. The trigger is the input or call path named in the issue.

The script derives severity from scores; scores cannot be changed in triage. Fix HIGH first, then MEDIUM; LOW is filed. Unscored findings block. Use `node <review.mjs> --rubric` and `~/.agent-config-studio/review-gate/calibration.md`, then `node <review.mjs> --calibrate` to check the reference cases. Filed findings (unprotected risk ≤ 10, or protected with likelihood 1) need no close status and may be fixed when the operator picks them; missing or invalid scores never file a finding. Grade criterion FAILs are never filed.
