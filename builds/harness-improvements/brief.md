# Harness improvements: builder brief

Worktree (shared with the orchestrator): `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-55d29230-3a76f5fc7956c998`, branch `co/harness-review-build-skill`, base `origin/main` 6e6a1b3f. One PR for the repo changes; the architect skill edit (outcome 4) is a local file outside the repo and is never committed.

Builder record: family opus, id claude-opus-5-5, effort medium (operator override: "make sure opus is doing the edits and not another Astra"; kept for every phase and fix). Dedicated judge: no (no irreversible action, no migration; every repo criterion is checkable by a test or a read of the text).

## Owner decisions (Cristian's words)

- D1: "yes lets do all 4, but lets make sure we dont over engineer it or add more unnecessary rules"
- D2: "make sure opus is doing the edits and not another Astra"; "I dont like Astra orchestrating ... Astra is a great building under the direction of neon."
- D3: the architect should restate outcomes to him, "not all the technical detail ones". Clarified: "So it's clean communcation for me instead of that jargon medium findings xyz".
- Standing: rule changes clarify or consolidate existing obligations; no new blanket rules, phases, frameworks, scoring, lint system or roles. Prefer shortening. `packs/review-gate/tests/review.test.mjs` is frozen (AGENTS.md). No edits to CLAUDE.md, AGENTS.md or generated installs (`~/.claude/skills/*`, `~/.codex/skills/*`, `~/.agent-config-studio/review-gate/*` are installs: never edit them).

## DONE MEANS

### Outcome 1: the close's suggested slice can be run as printed

Evidence (field report `~/.agent-config-studio/field-reports/2026-12-18-review-mjs-close-reported-unseen-files-5856ff.json`): on a branch stacked on `origin/codex-build-commit`, the base branch got main merged in after the review started. `review.mjs --close` measured coverage from the review's recorded base 14e674ea (`recordBase` → `coverBase`, which only moves forward for default-branch reviews; `packs/review-gate/runtime/review.mjs:4830-4845`), found four review SKILL.md files unseen, and printed `Review exactly those files at the tip (REVIEW_PATHS=...)` (`review.mjs:3807-3812`). The slice run then used the current `REVIEW_BASE`, whose merge base with HEAD (e9671746) shows no change to those files, so `getDiff` refused: `REVIEW_PATHS (...) matches no file changed between origin/codex-build-commit and HEAD` (`review.mjs:1836-1838`). Only `REVIEW_BASE=14e674ea` made the slice possible. The installed `~/.agent-config-studio/review-gate/review.mjs` is byte-identical to the repo copy (checked with diff).

Done means:
- 1a. When the base the close measured from differs from the base the slice would get from the review's own recorded base ref (merge base of `review.base` and HEAD, or that ref can't be resolved), the close's `Unseen:` line names the exact command to run, including `REVIEW_BASE=<full coverage-base sha>` alongside `REVIEW_PATHS=...`. Running that slice exactly as printed reviews those files, and closing it at the tip makes `--summary` (and the push gate's coverage) report the tip covered.
- 1b. Normal case (default-branch review, or any review whose coverage base equals the merge base of its recorded base ref and HEAD): the `Unseen:` output is byte-for-byte what it is today (no `REVIEW_BASE=`). Existing tests that pin it stay green unchanged.
- 1c. The same treatment on the sibling message that suggests a slice: `uncoveredNote` (`review.mjs:5033-5045`), used by `--summary`/`--tier-json` refusals and the push gate. Its coverage base is `result.base`; the reference review is `result.anchor.review` (check this). Same rule: add `REVIEW_BASE=<sha>` only when it differs from what the anchor review's recorded base ref resolves to.
- 1d. Coverage itself does not change: no file becomes covered that is not covered today, no unclosed review is credited, nothing is auto-exempted, no finding is bypassed. BM3/BM14 in `packs/review-gate/tests/review.basemerge.test.mjs` (a review based on another branch gets none of the default-branch rules) stay green.
- 1e. A focused regression test in a NEW test file (suggestion: `packs/review-gate/tests/review.stackbase.test.mjs`, registered in `tests/SUITE` like its neighbours, with the same lanes as `review.basemerge.test.mjs`) builds both cases in a temp repo with stubbed model CLIs (copy the fixture pattern from `review.basemerge.test.mjs`): (i) stacked case: branch based on a non-default base branch, review + close; then main moves, main is merged into the base branch, and the base branch is merged into the feature branch; the close at the merge tip is partial and prints `REVIEW_BASE=<sha> REVIEW_PATHS=...`; the test runs the slice with exactly those env values, closes it at the tip, and asserts `--summary` exits 0 (covered). It also asserts the old instruction (current `REVIEW_BASE` only) still refuses, proving the printed base is what makes it work. (ii) normal case: a default-branch review left partially unseen prints no `REVIEW_BASE=` and its printed slice works. The test must fail on main 6e6a1b3f (show this by running it with the runtime change stashed or reverted in a scratch copy, never by editing the test) and pass after.

Suggested approach (say so before building if you see a problem): compute `suggestBase = coverage base` and `sliceBase = reviewBase(review.base || BASE, head)` in a try; when they differ or the second throws, prefix `REVIEW_BASE=<coverage base>`. This condition is pre-approved as a correction to existing output; it is not new decision logic. Any other new guard, matcher or coverage rule is a STOP.

### Outcome 2: builders own affected checks a broad suite skips

Evidence: in #174 (8e0c9b7), `node tests/run.mjs` stopped at its first failing file (the runner stops new files after a failure, `tests/run.mjs` header), so the affected catalog test never ran before review; two HIGH findings later named the same defect; the catalog test, run directly, failed at 8e0c9b7 and passed at a41af18.

Done means: the **CHECKS** bullet in `packs/build/skills/claude/build/SKILL.md:77` and `packs/build/skills/codex/build/SKILL.md:77` (same wording in both, adjusted only where the harnesses already differ) says, within the existing bullet, that when a broad run exits early, the affected checks it left unrun are still the builder's: run the relevant ones directly where practical and report any not run. Refine, don't add a new section or rule; the bullet should end no longer than necessary (aim for one added sentence or fewer, trimming redundancy where you can).

### Outcome 3: code-review coordination uses prior closed coverage and outstanding findings to pick narrow slices

Evidence: on loop-rules-slim, 20 unchanged diffs were re-read in later passes because earlier rounds were never closed (no close, so no credit); on playground-engine, broad directory selection re-read 4 files a valid earlier close already covered (one of those re-reads did catch a real defect, so freedom to read more stays).

Done means: in both `packs/review-gate/skills/claude/code-review/SKILL.md` and `packs/review-gate/skills/codex/code-review/SKILL.md`, the existing slice/unseen wording (around lines 29-37 / 28-36) tells the coordinator to choose a slice from what is actually outstanding: the files the close or gate names as unseen and the files outstanding findings cite, because closed coverage at the same content already counts; and that only a closed review grants coverage (so close a round before relying on it). It keeps the reviewer's and coordinator's freedom to include dependencies or context when there is a reason. It also says to use the `REVIEW_BASE` the close prints with the slice when it prints one (outcome 1). No automatic filtering, no new scoring. Fold into existing sentences; net length should stay about the same or shrink. Both copies say the same thing.

### Outcome 4: architect Handback restates outcomes, not routine detail

Evidence: repeated routine worker relays and re-asked settled decisions in Ortega sessions; the global working agreement already says "Answer first" and to name work in plain words.

Done means: `~/.agents/skills/architect/SKILL.md` (a real file; `~/.claude/skills/architect` and `~/.codex/skills/architect` are symlinks to its folder) is edited in place, Handback section only. When reporting to Cristian, the architect communicates outcomes against his intent, how each was verified, material risks, and only the decisions he needs to make; routine worker relays and technical detail stay in the work record, available on demand; decisions he already made are not re-asked. Per D3's clarification, this covers progress updates as well as handback, in plain language: the outcome, the practical impact of any remaining risk, and the decisions needed. Routine severity counts, agent chatter and technical mechanics stay in the work record. Mandatory PR disclosures stay, and an individual finding shown to him still carries its numbers. Fold this into the same Handback wording edit: no extra rule, template or scope. Every existing obligation in that section stays: the PR owner verifies evidence and runs gates; walk every decision before accepting a phase, fix or polish result; nothing approved removed or weakened, nothing unasked added; verify uncovered visible behavior directly; return gaps to the owner; no duplicate reviews; preserve unresolved evidence and material risks; context-handoff contents. Prefer tightening existing sentences so the section grows by at most a sentence or two. Do not edit other sections. A backup already exists at `~/.agent-config-studio/backups/architect-skill/SKILL.md.2026-12-19.bak` (sha256 cddc8393…); do not touch it. After editing, verify both symlinks still resolve to the edited file (`readlink`, and `diff` through each path).

## READ FIRST

- Review runtime: `packs/review-gate/runtime/review.mjs` (close at 3735-3812, `reviewBase` 1814, `getDiff` 1822-1840, `defaultBased`/`coverBase`/`recordBase` 4830-4845, `manifestCover` 4930-4985, `uncoveredNote` 5033-5045).
- Fixture pattern and the default-branch rules: `packs/review-gate/tests/review.basemerge.test.mjs` (BM3, BM14 cover non-default bases).
- Tests that may pin skill or message text: `packs/review-gate/tests/review.skills.test.mjs`, `review.packs.test.mjs`, `review.close.test.mjs`, `review.slices.test.mjs`, `review.coverage.test.mjs`, `tests/loop-references.mjs`, `tests/build-builder-skill.mjs`.
- CI runs `node tests/run.mjs offline --jobs 4` (`.github/workflows/ci.yml:68-76`); verify.sh runs `node tests/run.mjs --local`. The runner stops starting new files after the first failure; report every file it left unrun.
- Audit summary: `/var/folders/8k/8pc_bcd90kv7g5n5jj5gl3v80000gn/T/harness-audit.3SPDAK/conclusion.md`.

## OWNS

- `packs/review-gate/runtime/review.mjs` (the two slice-suggestion messages and the helper they need only)
- the new test file and its one line in `tests/SUITE`
- `packs/build/skills/claude/build/SKILL.md`, `packs/build/skills/codex/build/SKILL.md` (CHECKS bullet only)
- `packs/review-gate/skills/claude/code-review/SKILL.md`, `packs/review-gate/skills/codex/code-review/SKILL.md` (slice/unseen wording only)
- `~/.agents/skills/architect/SKILL.md` (Handback section only; not committed)
- `builds/harness-improvements/log.md` (your decisions log)

## MUST NOT TOUCH

- D1, D2, D3 above. No new rules, phases, frameworks, scoring, lint system or roles.
- `packs/review-gate/tests/review.test.mjs` (frozen). Any other existing test file: never loosen or rewrite an assertion. If an existing test pins text you need to change, STOP and report the test, the line and what you recommend.
- Coverage logic (`judge`, `manifestCover`, `coverBase`, `defaultBased`, `changesBetween`): no behavior change.
- CLAUDE.md, AGENTS.md, generated installs under `~/.claude`, `~/.codex`, `~/.agent-config-studio`, the live review log and config, the backup file.
- No new dependencies. Never push, open a PR, merge, run reviews (`review.mjs` outside tests), grades or other models.

## CHECKS

Run in the foreground with a timeout long enough to finish; report each command, exit status and result lines.

- the new test file directly (`node --test packs/review-gate/tests/<new>.test.mjs`), plus its pre-fix failure demonstration
- `node --test packs/review-gate/tests/review.basemerge.test.mjs packs/review-gate/tests/review.close.test.mjs packs/review-gate/tests/review.slices.test.mjs packs/review-gate/tests/review.coverage.test.mjs packs/review-gate/tests/review.skills.test.mjs packs/review-gate/tests/review.packs.test.mjs`
- `node tests/loop-references.mjs`
- `node tests/build-builder-skill.mjs`
- `node tests/suite-coverage.mjs`
- `node tests/run.mjs offline --jobs 4` (the CI gate). If it stops early, run the affected files it left unrun directly, and name any still unrun. Separate failures your change causes from failures already present on 6e6a1b3f (check a failing file on a clean checkout of 6e6a1b3f in a scratch `git worktree add` under the scratchpad or with `git stash`-free means before calling it baseline).
- For outcome 4: `readlink ~/.claude/skills/architect ~/.codex/skills/architect`, `diff ~/.agents/skills/architect/SKILL.md ~/.claude/skills/architect/SKILL.md`, same for codex, and `diff ~/.agent-config-studio/backups/architect-skill/SKILL.md.2026-12-19.bak ~/.agents/skills/architect/SKILL.md` (show the diff in your report).

## Commits

Commit per outcome with plain one-line messages, e.g. `Close names the base its suggested slice needs on a moved stacked base`, `Builders run affected checks a stopped suite skipped`, `Slices start from unseen files and outstanding findings`. Commit the build folder (`builds/harness-improvements/`) with your last commit. No test-only commit is needed for a new test file; if you are ever told to change an existing test, that goes in its own test-only commit naming each assertion.

## STOP

Stop if the brief removes, replaces or contradicts an owner decision without saying the owner changed it. Before editing, compare the outcomes with the existing tests; if they conflict, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic) beyond the pre-approved base comparison in outcome 1: propose it and the orchestrator decides, preferring the simpler fix. Every callback carries a recommended answer. Otherwise resolve what the brief, plan or repo answers and keep moving; come back when all four outcomes are committed (outcome 4 edited and verified) with the per-outcome evidence.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
