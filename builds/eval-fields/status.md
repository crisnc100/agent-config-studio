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
| A1 | Every ask-model --build snippet in both launch.md files passes --goal and --stage when set | new test runs the real snippets with a stub ask-model | PASS — tests/build-eval-fields.mjs 6/6 (orchestrator run), bash+zsh, both harnesses |
| A2 | Every --record-build snippet passes --goal and --stage, and --duration-ms only when a measured duration exists | new test, with and without DURATION_MS | PASS — same test: fields only when supplied; --outcome last |
| A3 | --duration-ms never reaches an ask-model --build call | new test | PASS — same test: duration only on record calls |
| A4 | Docs say ask-model --build logs itself; no extra --record-build for it (one record per run) | read launch.md both harnesses | PASS — launch.md both harnesses, first two paragraphs |
| A5 | Resume and fix launches carry stage resume / fix through | new test | PASS — same test: THREAD_ID resume with stage resume; fix on record |
| A6 | Real ask-model --record-build, given the snippet's args, logs goal, stage, durationMs | new test against tools/ask-model.mjs with a temp HOME | PASS — same test writes via real tools/ask-model.mjs; live: two installed --record-build lines (stage phase, resume) with goal eval-fields, durationMs null (delegate reports none) |
| A7 | Existing suites pass: loop-references, build-builder-skill, loop-report, suite-coverage | commands below | PASS — build-builder-skill 44, loop-references 3, loop-report 5, ask-model-allow-command 10, suite-coverage 33; pack review.skills+packs 52/11 identical failing set on af9e41ec; models-scripts and models-backup (local-only, real home) fail on af9e41ec too |
| A8 | No existing test file changes; flags are omitted when the variables are unset, so a missing label never blocks a build | git diff --stat main + existing suites unchanged | PASS — git diff origin/main: tests/ only adds build-eval-fields.mjs and one SUITE line |

## Review

Review 2026-12-18-19-48-14-54f5d8 (fable, cross-vendor from astra): 0 high, 0 medium, 2 low filed (f1 zsh without -f in the new test; f2 invalid optional label makes the Claude CLI record exit 2). Security: required, not run (only docs and tests changed). No fix round.

## CI fix

Linux CI failed the new test (PHASE_RESULT=/dev/stdout: "No such device or address"). Commits 5129bd3c (temp result file for the Codex launch route) and 4a644f8e (parse stdout plus that file, restoring duplicate-call detection). Slice review 2026-12-18-19-59-47-ce0b73 (fable): 1 LOW filed (the stdout loss), fixed in 4a644f8e; fix check fix-1797624058483-98c253: 0 findings. Test-change check: no assertion or case removed or weakened.
