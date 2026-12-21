---
name: advisor
description: "Get decision support from another model while direction isn't settled: scope, architecture, what to cut, what to do first. Use when the session faces such a call, or the user asks for 'the advisor's take', 'an advisor read' or 'a second opinion on the plan'. The advisor may inspect the relevant evidence. Asks one model from the `advisor` role in ACS (Models → Roles) by default; also second (the role's second opinion), both (the two, blind, in parallel), or any family the user names. Returns a scope verdict, advice, and only the questions a human must decide. To assess an answer that already exists, use /second-opinion."
---

# /advisor: help with a decision

| Command | Use it when | The model |
|---|---|---|
| `/advisor` | direction isn't settled | may inspect the relevant evidence |
| `/second-opinion` | an answer or recommendation already exists | reasons from the text it is given |

Not a code review (`/code-review`), a root-cause hunt (`/investigate`), or the Bounce in `/build`, which attacks a written plan. Skip it when the spec, the repo or the user's words already settle the question.

**Who starts it.** The architect, at its own discretion, or the user by asking. An orchestrator sends its questions to the architect, who answers them or approves the consult and adds the operator's intent and decisions to the brief. With no architect, the orchestrator is the architect. Builders and reviewers never call it.

## Who answers

Ask **one** model, without asking the user which.

| Method | Who |
|---|---|
| `advisor` (default) | The first available family in the `advisor` role (`use` in `model-id --role advisor --json`) that didn't write the direction being judged, from another vendor when the role offers one. |
| `second` | The role's second opinion (`alt`). |
| `both` | The role's family and its second opinion. |
| `<family>` | The one the user named, in the role or not, at the effort they named. Several names: ask each. |

- If only the family that wrote the direction is left, use `second` when the role has one. Otherwise ask that family.
- When the advisor shares the author's family or vendor, say so with the verdict.
- With no `alt` set, `second` and `both` are unavailable. Say so; never invent one.
- Several models answer blind and in parallel, from the same brief, in fresh calls.

## 1. Write the brief

The advisor knows nothing about this session, and a thin brief gets generic advice. Read `model-id --flavor <family>` for each advisor, then write `advisor-brief.md` in the task folder or a scratch folder:

1. **THE ASK**: what the user wants, in their terms, with the operator's intent and decisions.
2. **WHAT WE KNOW**: conclusions from the code and conversation, including what already exists that overlaps. No raw dumps.
3. **CURRENT DIRECTION**: what you intend to do, stated as a position to attack.
4. **DECISIONS IN PLAY**: the 1–4 calls the advice should land on.
5. **READ FIRST**: absolute paths to the few files that ground the decision.

## 2. Ask

Read `consulting.md`, beside this file, first. It chooses between T3 Code and the terminal, and covers results and failures.

**With T3 Code:** the task is its advice-only text, then the whole brief, then `advisor-contract.md`, beside this file.

**In the terminal:** run this from the repository the advice is about.

```bash
METHOD=advisor                                  # advisor | second | both | the family the user named
DIR="<absolute path of the folder holding advisor-brief.md>"
CONTRACT="${CODEX_HOME:-$HOME/.codex}/skills/advisor/advisor-contract.md"
{ printf 'Read %s/advisor-brief.md, then the READ FIRST files it names. ' "$DIR"; cat "$CONTRACT"; } > "$DIR/advisor-prompt.md"
{ printf 'You have no shell here and cannot run commands or tests, whatever the contract below allows. Judge from this brief and the files you can read in this repository, and name what you could not verify.\n\n' &&
  cat "$DIR/advisor-brief.md" && printf '\n\n' && cat "$CONTRACT"; } > "$DIR/advisor-prompt-no-shell.md" ||
  rm -f "$DIR/advisor-prompt-no-shell.md"     # no half prompt and no stale one: ask-model then refuses with exit 64
ask_advisor() {
  local who family
  case "$1" in
    advisor) who=(--role advisor)
             family=$(model-id --role advisor 2>/dev/null | sed 's/^family=//; s/ .*//') ;;
    second)  who=(--role advisor --second)      # its alt at its altEffort; none set: no effort flag
             family=$(model-id --role advisor 2>/dev/null | sed 's/.* alt=//') ;;
    *)       who=(--family "$1"); family=$1 ;;
  esac
  # The id only picks the mode; when this lookup fails, ask-model says why and exits 64.
  if [[ "$(model-id "$family" 2>/dev/null || true)" == gemini-* ]]; then
ask-model "${who[@]}" --prompt-file "$DIR/advisor-prompt-no-shell.md"
  else
ask-model "${who[@]}" --investigate --prompt-file "$DIR/advisor-prompt.md"
  fi
}
if [ "$METHOD" = both ]; then
  OUT=$(mktemp -d "${TMPDIR:-/tmp}/advisor.XXXXXX")
  for m in advisor second; do
    ( ask_advisor "$m" > "$OUT/$m.out" 2> "$OUT/$m.err"; echo $? > "$OUT/$m.exit" ) &
  done
  wait; grep . "$OUT"/*.exit                    # each side's exit code, and where its .out and .err are
else
  ask_advisor "$METHOD"
fi
```

- **Any `METHOD=<family>`,** the role's first family included: add `--effort <e>` to both `ask-model` lines. Use the effort the user named for that family, else what `model-id --effort <family> --role advisor` prints (none printed: no flag).
- **An effort named for `advisor` or `second`** goes on the same two lines. For `both`, run the two as separate blocks, in parallel, each with its own effort and `DIR`.
- **Several named families:** run the block once per family, in parallel, each with its own effort and its own `DIR` holding a copy of the brief.
- **`both`:** it prints each side's exit code. Label each answer from the `ask-model: <family> (<id>, effort …, …)` line in its `.err` file, which may not be the first: a pause warning can come before it and name another family. A changed file shows in both reports; don't guess who changed it.

**`--investigate` gives the advisor a shell** to verify things. It is told never to change files, and ask-model reports any change to the work tree. The shell runs inside its CLI's own sandbox; where that can't run, ask-model exits 4 and runs nothing.

**A `gemini-…` advisor gets no shell** in the terminal, and reads only the repository you call from. The block handles that. Put the evidence in the brief: the output of any command that matters, and excerpts of files outside the repository.

In a Codex seat, Codex's sandbox can block the terminal call: see "From a Codex seat" in `consulting.md`.

## 3. Bring it back

1. Check each factual claim against the repo. Adopt what holds, and note where the advisor lacked context.
2. Screen its questions with the lookup test: if code, a command or the brief answers one, answer it yourself and drop it.
3. Return it to whoever asked; the architect presents it to the operator. Give the model that answered (or **unverified**), the verdict, the advice worth acting on with your own agreement or disagreement, and the surviving questions with recommended answers.
4. Where models split on judgment, show both sides at their strongest and pick no winner.

Advice never authorizes a scope change or implementation. The human decides scope.
