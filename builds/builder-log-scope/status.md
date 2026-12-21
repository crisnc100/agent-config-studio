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

| ID | Result | Evidence |
|---|---|---|
| A1 | PASS | Line 89 of both copies carries the approved "Tested" sentence verbatim (`git diff 6ff1f479`) |
| A2 | PASS | `grep -n "log\.md\|build folder" packs/build/skills/*/build/*.md`: 5 hits before, 2 after, both the scoped line 89 |
| A3 | PASS | Diff is 5 changed lines in 2 files; brief parts, sibling check, STOPs and gates untouched |
| A4 | PASS | `lib/packs.js:361` installs each variant to its home; `:363-364` sends the Claude copy to `~/.gemini/config/skills`; `:334-335` gives Grok the Claude copy |
| A5 | PASS (text only) | Authorized log: this build wrote and committed `log.md` under an explicit grant. Restricted write: the "Otherwise" sentence applies and no other line grants a build write. Live model behavior not tested in this PR |
| A6 | PASS | `build-builder-skill` 44/44, `loop-references` 3/3, `packs-catalog` 105/105 |

Review 2026-12-21-17-32-54-348664 (astra, cross-vendor from the opus builder): 0 findings. Security: not required (docs only). Closed complete at b1fc44ea with `node tests/run.mjs offline --jobs 6 && node tests/run.mjs packs --jobs 4`. Merge tier LOW. No merge by agents in this PR, per the architect's brief.

Out of scope, left as is: orchestrator-side build-folder lines in `packs/review-gate/skills/*/pr-review/SKILL.md:32-33` and `code-review/SKILL.md:15-17`. The home-file sentence "(build folder included)" appears in `~/.claude/CLAUDE.md:29`, `~/.codex/AGENTS.md:77` and `~/.gemini/AGENTS.md:32`; the parent activates that change after merge.
