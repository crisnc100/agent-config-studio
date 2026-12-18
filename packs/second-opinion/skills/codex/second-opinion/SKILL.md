---
name: second-opinion
description: "Get one or more specific models' take on a situation, answer, or recommendation outside the advisor, code-review and investigation lanes. Use when the user says 'what does <model> think', 'get a second opinion', 'run this by <family>', 'ask all of them', or pastes an AI response and wants another model's view of it."
---

# Second opinion

Ask another model what it thinks and pass the answer back to the calling agent. Opinion only. This never replaces /advisor, /code-review or an investigation; if the request is a scope/direction call, a diff review, or a root-cause hunt, use that instead.

## Models

The families come from ACS (Models → Roles), never from this file. **The offered families** are:

- the `second-opinion` role's families, in order (`model-id --role second-opinion --json`: `use`), when that role exists. It is a custom role: add it, and set each member's effort, in ACS → Models → Roles;
- otherwise, without repeats, the `advisor` role's family and its second opinion (`model-id --role advisor --json`: `family`, `alt`) and the `reviewer` role's families (`model-id --role reviewer --json`: `use`). `model-id` says `unknown role "second-opinion"` when there is no such role; a role whose members are all paused still exists.

A family whose CLI is not installed is skipped and named. `ask-model` resolves each id, and each effort comes from ACS as below; never hardcode an id or an effort. If a family does not resolve (ask-model exit 64), say so and skip that model; if `ask-model` or `model-id` itself is missing, say so and point the user at `acs install-model-id`.

## Choosing the model

| User says | Action |
|---|---|
| Names a family ("what does <family> think") | Use it directly, even if it is not an offered family. Do not ask. |
| Says "all" / "all of them" | Run every offered family (see Running all). |
| Asks for a second opinion, names no model | Ask which one, listing the offered families, or all: ask your parent when you were dispatched with a brief, otherwise the user. Wait for the answer. |

**Under an orchestrator.** A seat dispatched with a brief asks its parent, never the user, which model to use. An orchestrator's `/second-opinion all` goes through the architect first: the orchestrator sends its questions to the architect, who answers them from the operator's intent, decisions and the brief, or approves the run and adds that intent and those decisions to the prompt. When no architect exists, the orchestrator is the architect. Builders never call it.

## What to send

Read `model-id --flavor <family>` for each chosen family first, then build one prompt from all three:
1. The last AI response or recommendation (the main subject).
2. The relevant conversation leading up to it.
3. The user's specific question, if they asked one.

State the question for the model plainly at the end of the prompt. Do not trim the AI response being judged.

## Constraints on the chosen model

Read-only. The model gives an opinion only: no edits, no tool use. Say so in the prompt; ask-model's read-only call enforces the no-edits part.

The family's id and effort: a role member's effort comes from its role, any other family's from its flavor.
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
`ask-model` picks the CLI from the model id, keeps it read-only with no MCP, and checks the answering model where the CLI reports one. The answer is on stdout; one stderr line names the family, id and effort. Exit 0 is the answer. 2: another model answered — not this family's answer; don't present it. 3: the family's CLI is not installed — skip it and say so. 4: the call failed — say so, with the reason from stderr. An `ENOTFOUND` error (exit 4) means the Codex sandbox blocked the network — re-run escalated, never report it as an answer. 64: the family does not resolve — skip it and say so.

## Output

Return the answer to the calling orchestrator agent, labeled with the model's family, as-is. Do not rewrite or soften it.

## Running all

Run the offered families in parallel, blind to each other: send each the same prompt, no cross-sharing of answers. Return each answer separately, labeled by family, then a short synthesis of where they agree and where they disagree. Do not pick a winner on points of disagreement.

One background job per family, the same prompt file, each answer kept under its family's name:
```bash
OUT=$(mktemp -d "${TMPDIR:-/tmp}/second-opinion.XXXXXX")
ROLES=second-opinion,advisor,reviewer; case "$(model-id --role second-opinion --json 2>&1 || true)" in *'unknown role "second-opinion"'*) ROLES=advisor,reviewer ;; esac
for family in <the offered families>; do
  ( ask-model --family "$family" --effort-from "$ROLES" --prompt-file "$PROMPT_FILE" > "$OUT/$family.out" 2> "$OUT/$family.err"; echo $? > "$OUT/$family.exit" ) &
done
wait
```
Read each family's `.exit` the way the exit codes above say; a family that did not answer 0 is named, never dropped.
