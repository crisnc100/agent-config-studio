# Builder log scope · status

**Outcome.** The build skill's builder rule stops granting log and build-folder writes on its own: a builder writes `log.md` only when the approved scope allows it, otherwise its choices go in the handback.

**Path.** Lightweight, one PR (the Claude and Codex copies are coupled). Dedicated judge: no; a wording change to two skill copies, reversible, checkable by text and the existing pack tests.

**Builder record.** `{"family":"opus","id":"claude-opus-5-5","effort":"medium","mode":"explicit","reason":"architect named Opus at medium for this task","operatorNamed":true}`. Route: native Claude subagent, same worktree.

## Decisions

- D1 (Cristian): "Fixing the underlining ownership contradiction: yes, I think we should do that, 100%."
- D2 (Cristian): "use opus again and dont over engineer it".
- Approved approach (architect): correct ownership and remove duplication only; keep the six-part format, the verbatim sibling check, existing STOPs, phase commits and review gates. A request to log never expands edit authority. No new skill, enforcement, broad rewrite or format change. Home files untouched.

## Evidence for the rule change

Two pilot logs show the conflict in 6/6 control briefs: `~/.agent-config-studio/harness/brief-pilot-63LsGT/results.md` and `~/.agent-config-studio/harness/brief-scope-6I6d36/results.md`.

## Acceptance criteria

| ID | Criterion | Check |
|---|---|---|
| A1 | Both SKILL.md copies carry the scoped logging rule in "What every builder does" | grep both copies |
| A2 | No unconditional log or build-folder write remains in either copy | grep for `log.md` and `build folder` |
| A3 | Six parts, sibling check text, STOPs and review gates unchanged | `git diff` touches only the logging wording |
| A4 | Every install route (Claude, Codex, Antigravity, Grok) receives a corrected copy | read the installer mapping |
| A5 | Authorized-log and restricted-write scenarios both read correctly against the final wording | focused text check |
| A6 | Pack tests pass | `node tests/build-builder-skill.mjs`, `node tests/loop-references.mjs`, `node tests/packs-catalog.mjs` |

## Checks run

(filled in at handback)
