# Status

- Phase 1 (Harness overview): built and committed; waiting on two owner decisions (see log.md, Deviations and stops): the two extra sidebar-count assertions, and adding `tools/` to the guard control copy in `tests/setup-guards.mjs`.
- Phase 2 (paired comparison): waiting on phase 1.

## Criteria (phase 1)
- C1: met. Fake-DOM test `tests/harness-ui.mjs`; nav tests updated.
- C2: met. `tests/harness-route.mjs`.
- C3: met. `tests/harness-overview.mjs`.
- C4: met. `tests/harness-overview.mjs`; `tests/loop-report.mjs` unchanged and passing.
- C5: partly. The empty state and the review eval case count are in; configured scenario folders arrive in phase 2.
- C15: not yet. `./verify.sh` stops at `tests/setup-guards.mjs` until the two decisions above are made.
- C6–C12, C14, C16: phase 2.
