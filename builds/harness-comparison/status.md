# Status

- Phase 1 (Harness overview): built; the phase 1 review's eleven MEDIUM findings fixed (see log.md).
- Phase 2 (paired comparison): built and committed.
- PR review fix round: all 28 findings fixed with tests (see log.md); ready for the fix check.

## Criteria
- C1–C4: met (phase 1; f1–f11 fixes in `tests/harness-overview-fixes.mjs`, `tests/harness-ui.mjs`).
- C5: met. `tests/harness-compare-unit.mjs` (folders, readiness), `tests/harness-compare-route.mjs` (inventory, empty home).
- C6: met. Route refusals: 0 and 6 scenarios, duplicate, unknown id, a path as id.
- C7: met. Preview lists every call with sizes; the stub's call count is unchanged by preview and refusals.
- C8: met. Prompt unit test (identical but the instructions); route test (same model and effort, both hashes, changed source refuses start).
- C9: met. Verdict unit tests per branch (older checks shown, never deciding); UI test of each part, verdict, notes and summary.
- C10: met. Both briefs in the API and the page; history read back from a new app instance; a record left running reads as interrupted.
- C11: met. No shell; ids server-made and checked; traversal refused; answer file and key never in the writer prompt, and a scenario listing an answer as context is not ready; fixture repo HEAD and status unchanged; isolated argv (no tools, MCP, settings or session) shown in the wiring test; `tests/guards.mjs` unchanged and passing.
- C12: met. The route test proves the fake CLI never started with the stub runner.
- C13, C14: for the owner's read of the page strings. The older checks are labeled in data and UI.
- C15: see the report's check list.
- C16: for the orchestrator (real local discovery, read-only).
