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
