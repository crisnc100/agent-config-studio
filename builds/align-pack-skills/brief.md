# Builder brief: align the ACS pack skills with the operator's instructions

Repo: agent-config-studio. Worktree: `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-a894d1b4-569278a0d6b06520`, branch `co/align-pack-skill-instructions`, from main at 1ad6ec8. You are the builder. Work only in this worktree. Commit your work; never push, open a PR, merge, or run reviews, grades or other models (`ask-model`, `review.mjs`, `codex`, `claude -p`, `/code-review`, `/advisor`, `/second-opinion`).

Goal: an agent reading the pack skills and the operator's `~/.claude/CLAUDE.md` together never has to choose between two orders. The decisions below are settled by the operator; do not reopen them. Edit pack SOURCES under `packs/`, never installed copies under `~`. Keep each skill's `claude` and `codex` variants in parallel (same rules, each in its own harness's wording and routes).

## DONE MEANS

1. **The builder brief lives in /build.** `packs/build/skills/{claude,codex}/build/SKILL.md` each hold ONE self-contained builder-brief contract that works for a reader who has never seen the operator's CLAUDE.md:
   - the six parts DONE MEANS, READ FIRST, OWNS, MUST NOT TOUCH, CHECKS and STOP, taken from `~/.claude/CLAUDE.md` "**Every builder brief contains**" (lines ~28-35). Generalize operator-specific words ("Cristian" → "the operator", "the architect" stays). Keep their substance;
   - the sibling check paragraph **word for word** (the quoted text starting "Before your last commit, list each check…" through "…put the list in your report.");
   - /build's own callback contract (claude :161-167, the five come-back triggers plus "every callback carries a recommended answer"), the "no scope creep, no new deps unless the plan names them" rule, and "record deliberate choices in log.md", folded in (e.g. callback triggers under STOP or right after it).
   - The other brief lists — claude `:17` (Lightweight row), `:159` (guided-phase step 1), `:227` (Dispatch paragraph) and their codex counterparts (codex `:155` and its Lightweight row) — are replaced by a reference to that one contract. No second list of brief parts remains in either build skill.
   - Any "5-part contract" (or other differently-named brief list) in `packs/` is fixed to point at /build's contract. (`grep -rn "5-part\|five-part" packs` found none at 1ad6ec8; re-check, including the investigate-like skills if any ship in packs.)
2. **Builder launch has one home: /build's dispatch section**, matching CLAUDE.md "**Builders run where Cristian can watch them**" (~line 90):
   - first choice: a delegate the app running the session shows in the thread (any vendor, its own worktree), launched with the recorded model id and effort;
   - otherwise a native subagent when the builder is the harness's own vendor (claude variant: `claude-…`; codex variant: `gpt-…`), else `ask-model --family … --build` (agy also needs `--allow-command` per test and commit command, as now);
   - a headless background shell only for a family none of those routes can run.
   - **Every route keeps a build-log entry**: the `ask-model --record-build` block applies to every route that is not `ask-model --build` (app delegate and native subagent). Note in the skill that the record's route label reads `native-subagent` for both (that is what `--record-build` writes today; don't change tools/ask-model.mjs).
   - **Every route keeps "builders never run reviews, grades or other models"**, stated in the brief/dispatch text for every route.
   - **`ACS_BUILDER`**: `ask-model --build` sets it (so review.mjs and ask-model refuse inside the builder). The app-delegate and native-subagent routes cannot set it. Say so plainly in the skill (on those routes the rule is enforced by the brief only). Do NOT add new enforcement.
   - `packs/orca/skills/{claude,codex}/orca-workflow/SKILL.md` agree: no `wnew` anywhere; worktrees come from the app/harness that runs the session (Orca's own worktree when Orca is that app), else `git worktree add` beside the project's trunk (never /tmp or a scratchpad). Remove "Never `orca worktree create`". Launching a builder as an Orca chat is the "app delegate shown in the thread" route when Orca runs the session, and points to /build's dispatch section for the rest (build log, model/effort, never-run-reviews). Keep `.worktrees.conf` mentions if any (the push hook reads them). Check whether `wtinit` / `wenv` mentions also depend on the retired worktree tools; if a mention only makes sense with `wnew`, remove or reword it, and report what you did.
3. **Close tests** say the same thing in all of: `packs/build/skills/*/build/SKILL.md` (claude :309, codex :314 "runs the whole test suite"), `packs/review-gate/skills/*/pr-review/SKILL.md` (:33/:67 and codex :32/:66), `packs/review-gate/skills/*/code-review/SKILL.md` (claude :104, codex :84) and `packs/review-gate/instructions/review-gate.md` (the block ACS generates into CLAUDE.md/AGENTS.md):
   - LOW and MEDIUM: targeted tests (`--test-cmd "<targeted command>"`).
   - HIGH: the test command CI runs, when it finishes locally in about 15 minutes without Docker; otherwise targeted tests, with CI running the rest.
   - The close still records the operator's `fullSuite` setting (or "not configured") at HIGH, as now.
   - No change to the gate runtime (`packs/review-gate/runtime/**`) unless a test or doc in the repo proves the new text and the code disagree — then STOP and report instead.
4. **One home for review rules.** /build's "Review policy (rules 1–11)" section (claude :346-358, codex counterpart) is replaced by a pointer to /code-review's "Review policy (rules 1–11)". Anything /build's copy has that code-review lacks and that is still true (check rule 4 Grade wording, rule 8's "Update a reviewed branch by merging the default branch into it, never by rebasing") moves INTO code-review's rules (both variants) so nothing is lost. Existing in-text references like "rule 4", "rule 3", "rule 8" in build must still resolve (they now mean code-review's rules; say so once).
   - In code-review (both variants), rule 1 becomes exactly: "A review never pauses for the operator: no agent asks him to run a command or approve a fix during the review cycle." Keep it rule 1 so numbering holds. No other copy of "involved only at PR merge" remains in packs/.
   - Drop the history-rewrite permission (rule 7: "A history rewrite (squash, split, rebase) after a review or Grade is allowed when the final tree is byte-identical…"). Replace rule 7's text, keeping the number, with a rule that says no agent rewrites a reviewed branch's history: force push is denied, and a reviewed branch is updated by merging the default branch into it, never by rebasing. (The gate's own tree-hash carry-over code stays as is; you may mention it only if a test needs it.)
5. **Advisor and second opinion go through the architect**, matching CLAUDE.md "**Advisor requests go through the architect**" (~line 45):
   - `packs/advisor/skills/{claude,codex}/advisor/SKILL.md`: the "when to use" lines (~:15-17), the present-results step (~:120), "the orchestrator decides whether a consult is worth buying" (~:124) and "run another only when the user agrees" (~:127) and their codex counterparts: an orchestrator sends its questions to the architect first; the architect answers them from the operator's intent, decisions and the brief, or approves the call and adds that intent and those decisions to the advisor's brief; results go back to whoever asked (the architect presents to the operator). Reuse /build's sentence verbatim: "When no architect exists, the orchestrator is the architect." Builders never call it (already true; keep).
   - `packs/second-opinion/skills/{claude,codex}/second-opinion/SKILL.md`: when dispatched with a brief, the seat asks its parent, not the user, which model to use (~:25 "ask which one, wait"); an orchestrator's `/second-opinion all` goes through the architect first, same rule and same fallback sentence.
   - Keep the `( … ) & … wait` fan-out blocks in both skills unchanged; they are allowed.
6. **Context pass** (`packs/review-gate/skills/{claude,codex}/context-pass/SKILL.md`): `:9` says it runs before review (it now says "on the fixed code before the one fix check", contradicting :3, :18, :100); every `codex exec` in both variants ends its argument list with `</dev/null`.
7. **Frozen test rule** in this repo's own agent instructions. No `CLAUDE.md` or `AGENTS.md` exists at the repo root. Create `AGENTS.md` at the root with this ACS-only rule (and a one-line `CLAUDE.md` containing `@AGENTS.md` so Claude Code loads it): `packs/review-gate/tests/review.test.mjs` is frozen, pinned at commit 4a5807e; it changes only with the operator's (Cristian's) explicit yes. Keep the file short: only this rule plus anything a test forces. Check `tests/readme.mjs`, `tests/suite-coverage.mjs`, packaging (`package.json` "files", `.npmignore`) so the new files don't break a test or ship in the npm package unintentionally.
8. **Optional, only if trivial.** Under an orchestrator whose family the builder role's note says must not build under it, the builder pick excludes that family. Suggestion: one sentence near /build's pick (claude :89-94) telling the orchestrator to add its own family to `EXCLUDED` before the pick when the builder role's note says that family never builds under its own orchestration; the existing `EXCLUDED` loop already passes `--exclude`. No family names in skill text (a lint forbids them). If this needs code beyond that sentence, or new decision logic, skip it and say why in your report.

## READ FIRST

- `~/.claude/CLAUDE.md` (the operator's global agreement; already updated by the architect): "Every builder brief contains" (~:28-35), "Builders run where Cristian can watch them" (~:90), "Advisor requests go through the architect" (~:45), "Review before the PR" (~:39, close-test line). Reading it grants no edit permission.
- The audit and two second opinions that found these conflicts (read for context; their line numbers refer to installed copies, which equal the pack sources): `/private/tmp/claude-501/-Users-cortega-Documents-Projects-personal-agent-config-studio-trunk/8e7c81d1-92c6-417a-8463-2eaf93de26e5/scratchpad/prompt-audit.md`, `…/scratchpad/so2/fable.out`, `…/scratchpad/so2/neon.out`.
- The two build variants differ in structure (codex has its own "Dispatch the recorded builder" section at ~:153 and its claude-builder route uses `CLAUDE_BASH_RULES`). Keep each variant's own routes; align the rules.
- `tools/ask-model.mjs:92-93,129`: `--record-build` writes `route: "native-subagent"`; there is no `--route` flag.
- Tests that pin pack skill text (found by grep at 1ad6ec8): `tests/packs-orca.mjs:98-100` pins `wnew <name>` and "Never `orca worktree create`"; `tests/packs-workflow.mjs:202` names `wnew` in the packs grid; `tests/build-builder-skill.mjs`; `packs/review-gate/tests/review.skills.test.mjs` (many text pins incl. :580-584 MERGE_RULE/CROSS_RULE wording, :687-737 close-once phrases; it is `manual` in tests/SUITE and already fails on main); `packs/review-gate/tests/review.packs.test.mjs` (`manual`, already fails on main; holds the no-family-name sweep); `review.close.test.mjs`, `review.guard.test.mjs`, `review.context-pass-skill.test.mjs`, `tests/packs-install.mjs`, `tests/packs-update.mjs`, `tests/packs-ui.mjs` read the instructions block or skills. Grep for more.
- CI groups (`.github/workflows/ci.yml`): `guards`, `offline` (`--jobs 4`), `packs` (`--jobs 4`; macOS runner uses `packs-macos`), `stranger-macos`, `package`. Test lists live in `tests/SUITE`.

## OWNS

- `packs/build/skills/{claude,codex}/build/SKILL.md`
- `packs/review-gate/skills/{claude,codex}/{code-review,pr-review,context-pass}/SKILL.md`
- `packs/review-gate/instructions/review-gate.md`
- `packs/advisor/skills/{claude,codex}/advisor/SKILL.md` (and `advisor-contract.md` beside it only if its text contradicts outcome 5)
- `packs/second-opinion/skills/{claude,codex}/second-opinion/SKILL.md`
- `packs/orca/skills/{claude,codex}/orca-workflow/SKILL.md`
- Any other file under `packs/` that carries a copy of a sentence changed above (e.g. packs/README.md, pack manifests that quote skill text), only to keep it consistent.
- New root `AGENTS.md` and `CLAUDE.md`.
- Existing tests whose assertions pin wording this brief rewrites (see test-change rules under STOP), and `builds/align-pack-skills/` (this folder: add `log.md` with your deliberate choices).

## MUST NOT TOUCH

- `packs/review-gate/tests/review.test.mjs` (frozen).
- `packs/review-gate/runtime/**` merge and push logic (`merge.mjs`, push hook, `review.mjs`) — no runtime edits at all in this PR unless you STOP and get a yes.
- `tools/ask-model.mjs`, `bin/model-id*`, `models.default.json`, roles.json, anything under `~`.
- The generated model guide's per-family briefing text (separate PR).
- Never weaken a test to pass. Never remove an assertion that guards behavior (as opposed to replaced wording).

## CHECKS

Run in the foreground with a long timeout (up to 600000 ms per command); never end a turn waiting on a background job. Report each command, its exit status and its result lines (counts, failures, and the diagnostic on a failure).

1. `node tests/run.mjs guards`
2. `node tests/run.mjs packs --jobs 4`
3. `node tests/run.mjs offline --jobs 6` — if it cannot finish inside one 600000 ms call, instead run every offline file that reads pack skills or the instructions block (at least `tests/packs-orca.mjs`, `tests/packs-workflow.mjs`, `tests/build-builder-skill.mjs`, `tests/packs-install.mjs`, `tests/packs-update.mjs`, `tests/packs-server.mjs`, `tests/packs-ui.mjs`, `tests/audit.mjs`, `tests/readme.mjs`, `tests/suite-coverage.mjs`) and say which you ran.
4. The two `manual` files that already fail on main: run `node --test packs/review-gate/tests/review.skills.test.mjs` and `node --test packs/review-gate/tests/review.packs.test.mjs` on main's tree first (`git stash` is shared — use `git worktree add` into a sibling dir beside this worktree, or `git show 1ad6ec8:<file>` comparisons, never bare `git stash`) and on your tip; report the failing test names in each. Your tip must add no new failure.
5. `grep -rn "wnew\|involved only at PR merge\|whole test suite\|before the one fix check\|history rewrite" packs` returns nothing that contradicts the outcomes.

## STOP

- Before editing, compare the outcomes with the existing tests. A test assertion that pins the exact wording this brief replaces (e.g. packs-orca's `wnew` pin) is an expected update: don't stop for it. Stop and report if a test pins **behavior** that conflicts with an outcome, even if a workaround exists; name the outcome, the test (file:line) and the rule you recommend.
- **Changing an existing test:** in its own commit touching test files only, never bundled with the skill change; the message names each changed assertion and the behavior it still guards. Swap whole-text checks for checks on the phrases that carry the rule, plus explicit absence checks for removed rules (e.g. assert `wnew` and "Never `orca worktree create`" are absent). The orchestrator has another vendor check it afterwards.
- Stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule in code): propose it and wait.
- Callback contract — come back only when: the brief does not determine a choice you must make; you need to deviate from the brief; a check has failed twice on the same step; you hit a scope or architecture decision; or the work is complete. Every callback carries your recommended answer. Anything derivable from the brief or the repo: resolve it and keep moving. No new dependencies.

## Commits

Commit in logical pieces (e.g. build brief+dispatch; review rules+close tests; advisor/second-opinion; context-pass; orca; repo AGENTS.md; test-only commits separately; `builds/align-pack-skills/log.md`). Plain, specific messages; no "per review"/"now" narration in code comments or docs (docs describe how things work, not the journey).

## Report

Commits (sha + subject), each CHECK with exit status and result lines, the manual-test failure sets before/after, each outcome 1-8 with PASS/SKIPPED and where (file:line), anything you could not reconcile (one line each), and the sibling-check list.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
