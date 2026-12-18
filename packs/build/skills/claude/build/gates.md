### Exact commands

Resolve the family, id, and effort for the gate being run. The CLI follows the model id prefix. Use the advisor commands for Bounce. Use the Grade commands only when Grade is required.

```
eval "$(model-id --role advisor || echo 'echo "model-id failed: run acs install-model-id (see the Agent Config Studio README)" >&2; exit 1')"   # Bounce: sets family=…, id=…, effort=… (alt=… is the second opinion)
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

Verdict comes back on **stdout**; ask-model's one status line goes to **stderr**. Capture stdout. A role that does not resolve exits 64 — stop and fix the role in ACS → Models → Roles rather than running something else.

**The gate command** — read-only, headless, never an in-session subagent (which may run on a different model). Write the gate's prompt to its file first; before writing the Bounce prompt, read `model-id --flavor <family>` for the family `model-id --role advisor` resolves. Run only the matching command and use Grade only when required.
```
ask-model --role advisor --prompt-file builds/<slug>/bounce-prompt.md     # Bounce
```
The Grade: pick the grader, write its prompt, then ask it. Set `ORCHESTRATOR` to the family running this build: a family never grades work it orchestrated, so the pick always excludes it. Write the Grade prompt to `builds/<slug>/grade-prompt.md` with the contract's `<resolved grader family>` and `<resolved model id>` left in; `pick_grader` fills them from its pick into the prompt that grader reads, and a replacement pick writes its own. After each pick, a replacement included, read `model-id --flavor "$family"` before that grader's `$GRADE_PROMPT` is used.
```bash
PICK_ARGS=(--pick judge --json)
PICK_ARGS+=(--exclude "${ORCHESTRATOR:?set ORCHESTRATOR to the family running this build}")
[ "$CROSS_FAMILY" = off ] || PICK_ARGS+=(--author "$BUILDER")
pick_grader() {
  GRADER=$(model-id "${PICK_ARGS[@]}" "$@" || exit 2) || { printf '%s\n' 'No grader: fix the judge role in ACS → Models → Roles, or run acs install-model-id.' >&2; return 2; }
  family=$(jq -er '.family | strings | select(length > 0)' <<< "$GRADER") || return 2
  id=$(jq -er '.id | strings | select(length > 0)' <<< "$GRADER") || return 2
  GRADE_PROMPT="builds/<slug>/grade-prompt.$family.md"
  sed -e "s|<resolved grader family>|$family|g" -e "s|<resolved model id>|$id|g" builds/<slug>/grade-prompt.md > "$GRADE_PROMPT"
}
pick_grader || exit 2
rc=0
ask-model --family "$family" --effort-from judge --prompt-file "$GRADE_PROMPT" --schema "$HOME/.claude/skills/build/grade.schema.json" || rc=$?   # its effort in the judge role, else its flavor's
if [ "$rc" = 3 ] || [ "$rc" = 4 ]; then
  pick_grader --exclude "$family" || exit 2
  rc=0
  ask-model --family "$family" --effort-from judge --prompt-file "$GRADE_PROMPT" --schema "$HOME/.claude/skills/build/grade.schema.json" || rc=$?
fi
exit "$rc"
```
ask-model picks the CLI from the id, keeps it read-only with no MCP, and checks the answering model where the CLI reports one. The block exits with `$rc`, the last ask's exit code; branch on that exit status, since a later shell call cannot read `$rc`: 0 the verdict; 2 another model answered — not a gate result. On 3 (the grader's CLI is not installed) or 4 (the call failed) the block has already picked once more with `--exclude "$family"` and asked that grader with its own prompt; say which ran. If that one fails too, report the Grade NOT RUN, never a pass.

**Bounce prompt** (critique a plan, no code yet): "Read plan.md and context.md in this folder. You are an adversarial reviewer with no attachment to this plan. Attack it: what is missing, what will break, what edge cases and failure modes did the author miss, and where is the acceptance bar too weak to catch a bad build? Be concrete. Do not rewrite the plan; list the gaps and why each matters."

**Grade prompt.** Include the original requirements, relevant decisions, current evidence, and precise risk. Supply the approved criteria from the plan, brief, or inline bar with stable IDs. Ask the judge to read the committed result and return PASS or FAIL for each criterion with specific evidence. Missing proof fails. Ask for any real bugs outside the criteria. Ask for exactly one JSON object. Append the JSON output contract verbatim to each Grade and recheck prompt; the Grade command fills in the grader family and model id from its pick.

```json
{"family":"<resolved grader family>","model":"<resolved model id>","criteria":[{"id":"<criterion id>","criterion":"<exact criterion text>","verdict":"PASS","evidence":"<file:line or test evidence>"}],"findings":[{"likelihood":5,"impact":5,"protected":false,"trigger":"<concrete normal-use input, command or call path>","issue":"<real bug outside the criteria>","file":"<path>","line":"<line>","evidence":"<evidence>"}]}
```

family, model and a non-empty criteria array are required. vendor (codex, claude or grok) and effort are optional; vendor is derived from the model id when absent. findings is optional; omit it or use [] when there are no extra bugs. Only id, criterion, verdict and evidence belong in each criterion; verdict is exactly PASS or FAIL. A finding has likelihood and impact (integers 1–10), protected (boolean), trigger (nonempty text), issue and evidence; file and line are optional. severity is optional comparison text, stored as reviewerSeverity and ignored when deriving severity. Missing or invalid scores are logged unscored and block as MEDIUM, without a grader re-ask. Evidence is required for every criterion and finding. No unknown keys and no quotes to locate. Keep criterion ids and text unchanged in the single recheck, which covers only the original FAIL criteria. New recheck findings receive scores under the same rubric and the script derives their severity; existing finding severity never changes in triage.

`codex review` does NOT accept `-m`, and its positional-prompt parsing is unreliable, so a codex-CLI grade goes through ask-model like any other.
The verdict prints on stdout; logs go to stderr. (A read-only sandbox can't run a `verify.sh` that writes temp files, which is fine: the deterministic checks already ran; the grade is the independent reasoned review on top.)
