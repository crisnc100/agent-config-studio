# Flexible builder briefs · status

Lightweight build, one PR. Builder: Opus medium, app delegate in the goal worktree, commits 0fc936d0 and d23e47c4. Decisions and criteria are in `plan.md`. Dedicated judge: no (reversible wording change, comparable clause by clause).

| ID | Expected | Observed | Verdict |
|---|---|---|---|
| A1 | No six-part mandate, fixed labels, verbatim sibling text, length limit or new format | The section opens "The writer chooses the structure, wording and length"; a search for the old labels, "six parts" and "word for word" in the build pack finds nothing | PASS |
| A2 | Every old obligation still stated | Owner's clause-by-clause read of the section against origin/main: outcome, context, scope, protections, checks (affected tests a stopped run left unrun included), stop conditions, callbacks, builder rules and sibling check all present. Only "One line each" (a format rule) is gone | PASS |
| A3 | Follow-ups may send only what changed; other cases self-contained; no contradiction | Second paragraph of the section; the `BRIEF_FILE` lines in both copies now accept a follow-up message | PASS |
| A4 | Flexibility never relaxes or adds an exception | Opening paragraph of the section | PASS |
| A5 | Copies identical, tests pass, no test edits | Contract section diff is empty; `build-builder-skill` 44/44, `loop-references` 3/3, `packs-catalog` 105/105; no test file in the diff | PASS |

Live model behavior with the final wording was not tested here; the six-case pilot behind the change tested the approach, not this text.

Review 2026-12-22-00-48-02-fa1752 (astra, another vendor than the builder): one finding, f1 MEDIUM 15/100 (the native Codex launch route still demanded a self-contained brief on every message). Fixed in d23e47c4. Security pass: not required (docs only).
