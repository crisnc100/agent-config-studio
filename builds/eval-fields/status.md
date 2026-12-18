# Connect the existing build eval fields

Outcome: every builder launch the build skill documents passes a stable goal and the
accurate stage to the build log, and records the real duration when known, using the
`--goal`, `--stage` and `--duration-ms` flags ask-model already supports.

Path: lightweight, one PR. Reason: doc snippets plus a focused test; ask-model already
records the fields and its own tests cover the logging.

Dedicated judge: no. None of the five triggers applies: doc and test change, fully
reversible, executable checks cover the snippets.

## Owner decisions

- D1: "yes lets connect the existing eval fields and then leave it alone for the next 2 weeks"
- D2: "I dont want us to over engineering"
- Keep the global 14-day shorter follow-up trial, owner intent, safety gates.
- packs/review-gate/tests/review.test.mjs is frozen.
- One PR. No new telemetry framework, no new policies, no other cleanup.
  No runtime or schema change unless strictly needed.

## Builder

```json
{"family":"astra","id":"gpt-6.3-astra","effort":"medium","selectedBy":"architect pick (run once)","route":"app delegate (Codex provider), shared worktree"}
```

## Acceptance criteria

| ID | Criterion | Verification | Result |
|---|---|---|---|
| A1 | Every ask-model --build snippet in both launch.md files passes --goal and --stage when set | new test runs the real snippets with a stub ask-model | pending |
| A2 | Every --record-build snippet passes --goal and --stage, and --duration-ms only when a measured duration exists | new test, with and without DURATION_MS | pending |
| A3 | --duration-ms never reaches an ask-model --build call | new test | pending |
| A4 | Docs say ask-model --build logs itself; no extra --record-build for it (one record per run) | read launch.md both harnesses | pending |
| A5 | Resume and fix launches carry stage resume / fix through | new test | pending |
| A6 | Real ask-model --record-build, given the snippet's args, logs goal, stage, durationMs | new test against tools/ask-model.mjs with a temp HOME | pending |
| A7 | Existing suites pass: loop-references, build-builder-skill, loop-report, suite-coverage | commands below | pending |
| A8 | No existing test file changes; flags are omitted when the variables are unset, so a missing label never blocks a build | git diff --stat main + existing suites unchanged | pending |
