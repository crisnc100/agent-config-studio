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

Before dispatching a worker, check the recorded owner's availability. When an automatic owner is confirmed paused, follow the replacement procedure in “Choose the builder once per task” in the adjacent `SKILL.md`. For a named override, confirm the explicit request from the task context. Review attribution uses the checked owner record even if that family has since been paused.

```bash
if [ "$BUILDER_LINEUP_STATE" = paused ] && [ "$OPERATOR_NAMED" = false ]; then
  printf '%s\n' 'Recorded automatic builder is paused. Follow the recorded replacement procedure.' >&2
  exit 2
fi
```
