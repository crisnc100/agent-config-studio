---
name: second-opinion
description: "Have another model assess an answer or recommendation that already exists, by reasoning only. Use when the user says 'what does <model> think', 'get a second opinion', 'run this by <family>' or 'ask all of them', or pastes an AI response and wants another model's view of it. Asks one suitable model by default, the ones the user names, or the whole lineup for 'all'. When direction isn't settled yet, use /advisor; for a diff, /code-review; for a root cause, /investigate."
---

# /second-opinion: assess an existing answer

| Command | Use it when | The model |
|---|---|---|
| `/second-opinion` | an answer or recommendation already exists | reasons from the text it is given |
| `/advisor` | direction isn't settled | may inspect the relevant evidence |

Not a code review (`/code-review`) or a root-cause hunt (`/investigate`).

**Who starts it.** The architect, at its own discretion, or the user by asking. An orchestrator sends its questions to the architect, who answers them or approves the consult and adds the operator's intent and decisions to the prompt. With no architect, the orchestrator is the architect. Builders and reviewers never call it.

## Who answers

| Asked for | Who |
|---|---|
| No model named | **One** model, without asking the user which: the first available family in the lineup that didn't write the answer being judged, from another vendor when the lineup offers one. If only the author's family or vendor is left, use it and say so. |
| Named model(s) | Exactly those, in the lineup or not, at the effort named. |
| "all" | The whole lineup. Only when explicitly asked. |

**The lineup** comes from ACS (Models → Roles):

- the `second-opinion` role's families, in order (`use` in `model-id --role second-opinion --json`), when that role exists. It is a custom role you can add;
- otherwise, without repeats, the `advisor` role's family and its second opinion (`family`, `alt` in `model-id --role advisor --json`), then the `reviewer` role's families (`use` in `model-id --role reviewer --json`).

Only `unknown role "second-opinion"` means the role doesn't exist; one whose members are all paused still does.

## What to send

Read `model-id --flavor <family>` for each chosen family, then write one prompt:

1. The answer or recommendation being judged, untrimmed.
2. The conversation that led to it.
3. The user's question, stated plainly at the end.

Say in it that the model gives an opinion only: no edits, no tools. Several models get the same prompt in fresh, parallel calls, and none sees another's answer.

## Ask

Read `consulting.md`, beside this file, first. It chooses between T3 Code and the terminal, and covers results and failures.

**With T3 Code:** the task is its two advice-only texts, then the whole prompt. The effort's roles are `second-opinion,advisor,reviewer`, without the first when that role doesn't exist.

**In the terminal, one model:**

```bash
family=<family>
PROMPT_FILE=$(mktemp "${TMPDIR:-/tmp}/second-opinion.XXXXXX")   # write the prompt (What to send) here
# The effort: the family's in the second-opinion role when that role exists, else in the advisor role, else in
# the reviewer role (its members[] entry, the alt's altEffort, or the role's effort); in none, its flavor effort;
# none set, no effort flag at all. ask-model refuses a role that does not exist, so leave second-opinion out then;
# test for that error, not the exit code: model-id also exits non-zero when every member is paused.
ROLES=second-opinion,advisor,reviewer; case "$(model-id --role second-opinion --json 2>&1 || true)" in *'unknown role "second-opinion"'*) ROLES=advisor,reviewer ;; esac
ask-model --family "$family" --effort-from "$ROLES" --prompt-file "$PROMPT_FILE"
```

**In the terminal, several:** in the same shell, with `PROMPT_FILE` set as above and `family` listing the chosen models.

```bash
OUT=$(mktemp -d "${TMPDIR:-/tmp}/second-opinion.XXXXXX")
ROLES=second-opinion,advisor,reviewer; case "$(model-id --role second-opinion --json 2>&1 || true)" in *'unknown role "second-opinion"'*) ROLES=advisor,reviewer ;; esac
for family in <the offered families>; do
  ( ask-model --family "$family" --effort-from "$ROLES" --prompt-file "$PROMPT_FILE" > "$OUT/$family.out" 2> "$OUT/$family.err"; echo $? > "$OUT/$family.exit" ) &
done
wait
```

Read each `.exit` file by the exit codes in `consulting.md`. A model that didn't answer is named, never dropped.

**A named effort** belongs to one family. Run that family through the single-model block with `--effort <e>` added to its `ask-model` line, once per such family with the same prompt. Families without one stay in the loop; run it all in parallel. Never add `--effort` to the loop: it would override every family's own.

In a Codex seat, Codex's sandbox can block the terminal call: see "From a Codex seat" in `consulting.md`.

## Bring it back

Return each answer as it came, labeled with the model that gave it (or **unverified**). Don't rewrite or soften it. Then add your own part, kept separate:

- check its factual claims against the repo;
- say what is worth acting on, and where you agree or disagree;
- with several models, say where they agree and where they split. On judgment, show both sides and pick no winner.

Advice never authorizes a scope change or implementation.
