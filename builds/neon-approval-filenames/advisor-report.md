## 1. SCOPE VERDICT

**Right-sized** — one bounded repair inside the approval branch is the correct direction, but neither candidate rule in the brief is the safe one; anchor on the approval word's shape, not on refusal phrasing or marker position.

## 2. ADVISORY

**Both findings are real.** At `tools/ask-model.mjs:1643` the tip reports every mixed message as clean, including f1's two fixtures and s1's `grep -n "not found"` variant. The control at `tests/ask-model-build-evidence.mjs:270` uses the hyphenated `./not-found.txt`, which never matches `/not found/`, so nothing pins the mixed case.

**Do not use explicit approval-need language.** It fails open on wording the repo already pins as a refusal.
- `tests/ask-model-build-denials.mjs:73` pins `no consent …` and `tests/ask-model-build.mjs:107` pins `approval needed`, alongside `approval required`. That is three phrasings in synthetic fixtures alone, and no real agy approval-ERROR wording is recorded.
- A required/needed phrase list reported these as clean in my prototype: `no consent for read of /repo/no such file.txt`, `awaiting approval: grep -n "not found" source`, `approvals required for /repo/ENOENT.md`.
- That is the same class of finding as s1 at the same likelihood, and it would spend your only fix round.

**Do not use leading-marker only.** It is the strongest for C2 and passes both C1 fixtures as written, but it narrows the goal.
- `open ./approvals.md: no such file or directory` and `cat: docs/consent-form.txt: No such file or directory` stay refused.
- Keep it only as the fallback if the human rejects any new matching logic.

**Recommended rule.** State it to Neon in words; Neon writes the expression.
- When the message has no missing-file marker, behaviour is exactly main: any `approval|consent` is approval-required.
- When it has a marker (the existing `ENOENT|no such file|not found` list, unchanged), it stays approval-required if `approval` or `consent` occurs at least once as a standalone word.
- It falls through to the existing not-found branch only when every occurrence is glued into a file name.
- "Glued" means either of two things: directly preceded by a word character, dot or slash; or running on through word characters or hyphens into a `.ext`.

**Why this is C1/C2 and not new scope.**
- It adds no label, no marker vocabulary and no phrase list, and it touches only line 1643.
- It narrows the carve-out `1d702de` already made: the messages classified differently from main become a strict subset of the tip's.
- It targets #124's actual cause, which is the keyword matching inside `approvals.md` and `consent-form.txt`.
- Unknown real wording fails closed: any phrasing with a free-standing approval or consent word stays refused whatever the echoed command or path contains.
- Because it lives in `agyRefusal`, the three call sites (`:1674`, `:1709`, `:1772`) keep agreeing.

**What I verified.** I patched a throwaway copy outside the repo with a prototype of this rule; the worktree is untouched.
- Five suites pass on the prototype: evidence 10/10, build 13/13, denials 7/7, alias 10/10, allow-command 9/9.
- `ask-model-agy.mjs` and `ask-model.mjs` could not run in my sandbox (nested `sandbox-exec` is blocked) and fail identically on the unmodified tree. The orchestrator must rerun those two.
- A 24-message matrix gave 21 as wanted. The three exceptions are the residuals below.

**Minimal test matrix.** Additions only, in a test-only commit, run RED on the tip first.

| # | Message | Expect | On tip |
|---|---|---|---|
| 1 | `approval required for /repo/ENOENT.md` | refused, approval-required | fails |
| 2 | `consent required for /repo/not found.txt` | refused | fails |
| 3 | `approval required for grep -n "not found" source` | refused | fails |
| 4 | `no consent for read of /repo/no such file.txt` | refused | fails |
| 5 | `open ./approvals.md: no such file or directory` | clean, not-found | passes |
| 6 | `stat /repo/docs/approval/notes.md: no such file or directory` | clean, not-found | passes |

- Row 4 proves the rule is not a phrase list.
- Rows 5 and 6 guard against silently narrowing to leading markers and cover a directory component.
- The existing four tests stay byte-identical.

**Residuals to record in `log.md`, not fix.**
- Fail-closed: a missing bare `approval` with no extension or slash, or a name with spaces such as `my consent form.txt`, is still refused.
- Fail-open: a real refusal whose only approval word is itself a file name, such as `blocked by approval.json policy: grep "not found" src`. This is rarer than f1's crafted-path trigger.

**Missing from the plan: the docs.** `docs/neon-builder.md:57` says an ERROR containing a matched word such as "approval" is counted as a refusal, which becomes untrue for the filename-only missing-file case. The planned context pass should add one sentence. Neon should not, because docs are outside its edit set.

**Cut.**
- Review suggestion (a), stripping the step's target path: it needs `tool_info.parameters` threaded into `agyRefusal(state, message)`, a signature and step-metadata change, and the subagent caller at `:1709` has no parameters.
- The need-phrase list, and any quote or path stripping.
- The other three weak spots at `log.md:34-36` (EISDIR-style errors, the permission-denied label, the split-update trace label). They are pre-existing and outside C1–C3.
- Any probe to learn agy's real wording. The rule is deliberately independent of it.

## 3. QUESTIONS

1. **Do you accept the two documented residuals rather than a broader file-name rule?** Recommended: yes. One is fail-closed and the other needs a refusal message with no free-standing approval or consent word; closing either means the path parser you ruled out. If you want no new matching logic at all, the fallback is leading-marker only, which leaves trailing-marker errors like `open ./approvals.md: no such file or directory` refused.
