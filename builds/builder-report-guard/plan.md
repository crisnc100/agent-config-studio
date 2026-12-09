# Plan: builders leave a factual record and cannot run reviews (one PR)

Outcome:
1. Every `ask-model --build` call that started its child returns `build.git` (headBefore, headAfter, commits, files, dirty, uncommitted) read via confined git, and `build.answerMissing: true` when the builder's turn ended with an empty answer (exit 4 kept). A failed build carries `build` with completed:false.
2. `ask-model --build` sets ACS_BUILDER=1 in the child's env only; under it ask-model refuses any call and review.mjs refuses every mode except --gate, with a message telling the builder the orchestrator runs reviews and models. tests/run.mjs strips ACS_BUILDER from each test's env.
3. Skill text (both harness copies): code-review and pr-review say the PR body carries the --summary reviewer lines and Deferred findings, never the full record; code-review describes the close/verify time limit and log; build skill says on answerMissing read build.git, run the checks yourself, do not re-dispatch.

Out of scope: review logic, deferrals, push-gate coverage, merge.mjs, the frozen review.test.mjs, Claude-native subagent builders, other model launchers (context-pass, merge.mjs).
Builder: opus (medium), test-first. Field report: a07788 (Sol builder ran reviews); Neon empty reports x3. Env reaching the codex child verified by the orchestrator.
