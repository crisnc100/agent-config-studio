# Fix round (one round; review 2026-12-01-00-10-03-d233a3)

Same worktree and branch. Read reviews/2026-12-01-00-10-03-d233a3/code-review.md for the full findings text, and builds/agent-build-command/test-weakening-check.md for Sol's check of commit 8f60af9.

## Goals (what must be true when done)
1. f1 MEDIUM 35/100 (likelihood 5 × impact 7), tools/ask-model.mjs:622: a resumed codex build must run under workspace-write whatever the operator's default sandbox config is; codex 0.171.0 rebuilds resume permissions from the current invocation's config. Suggestion: pass `--sandbox workspace-write` on the resume invocation in whatever position codex 0.171.0 accepts (check `codex exec resume --help` / `codex exec --help` locally; no model call). Test with a fake codex that records argv. This also covers s1 LOW (same root); update the docs/skill lines that claim a resumed session keeps its own sandbox so they match.
2. f2 MEDIUM 21/100 (likelihood 3 × impact 7), tools/ask-model.mjs:116: a malformed or non-existent resume id must never silently become a fresh build reported completed. Suggestion: require a UUID-shaped id for --resume, and fail (exit 4, not completed) when the resumed stream's thread.started id differs from the requested one. Tell me before building if comparing thread ids is new decision logic you think needs the advisor; tightening the existing id format check is a correction.
3. Test weakening (Sol found WEAKENING in 8f60af9; treat each as a MEDIUM): restore the strength of every assertion marked WEAKER in builds/agent-build-command/test-weakening-check.md: count direct codex calls on every Claude-harness dispatch and refusal path (must be zero), check --family is given as a flag (not a bare first arg), check the prompt-file content including multi-line briefs, check effort reaches codex on both fresh and resume paths (and no `-c model_reasoning_effort=` on empty-effort resume), give each run its own PHASE_RESULT or check it after each run, and the explicit effort override on fresh dispatch. Duplicate --resume rejection is a nice-to-have.

## Known context
- Gate: `ACS_SUITE=offline node tests/run.mjs offline --jobs 4`; the real-home guard fails when other sessions write under ~, so run the targeted files; I run the full suite at close.
- Filed, not in this round: f3 LOW (stderr tail on startup failure), s2 LOW (result file in writable TMPDIR). Do not fix them.
- Declined codex commands not failing the build stays as is (product choice, reported to Cris).

## Off limits
Agy build path, read-only modes, tests/review.test.mjs, the LOWs above. No push, PR, reviews or model calls.

## Commits
Test-first. Changes to existing tests in their own test-only commit naming each assertion and what it guards. Code fixes in separate commits. Commit the build folder with git add -f.

## Checks
node tests/ask-model-build-codex.mjs, tests/ask-model-build.mjs, tests/ask-model-allow-command.mjs, tests/build-builder-skill.mjs, tests/ask-model-build-evidence.mjs (foreground, long timeout; run outside the sandbox if /tmp or zsh tests fail inside it).

## Sibling check
Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.

Report: each goal with its fix commit and test, the sibling list.
