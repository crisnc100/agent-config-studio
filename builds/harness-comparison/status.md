# Status

Both phases built, reviewed and closed. `origin/main` (640cfe3e) merged in, no conflicts. Review: four slices (astra code, mythos security), all closed at the tip; `--summary` passes.

## Criteria

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| C1 | One Harness sidebar item opens the page with its four parts | Present; nav tests and UI test pass | `tests/harness-ui.mjs`, `tests/shell.mjs`, `tests/reshape-nav.mjs` | PASS |
| C2 | `GET /api/harness` returns the sections as JSON, read-only | 200 with roles, workflow, instructions, sources, evidence, scenarios, results; real-machine run read the local setup | `tests/harness-route.mjs`; local temp-home run | PASS |
| C3 | Instruction files, pack sources, honest unknowns | Covered, including installer homes, Antigravity's agreement, custom CLIs, Cursor delivery | `tests/harness-overview.mjs`, `tests/harness-overview-fixes.mjs` | PASS |
| C4 | Evidence counts for 14 days, no transcripts, empty states | Newest records kept under the cap; transcript scan off; `tests/loop-report.mjs` unchanged | same tests + loop-report | PASS |
| C5 | Scenario inventory from configured folders; empty state | Six local situations found and ready (temp-home run); fixtures cover refusals | `tests/harness-compare-route.mjs`; local run | PASS |
| C6 | 1–5 situations; refuses 0, 6+, unknown, paths | Refusals tested, no calls made | `tests/harness-compare-route.mjs` | PASS |
| C7 | Preview lists every call; nothing before explicit start | 15 calls for five situations, ~1.09M rough tokens; 0 calls made in the local run | route test; local run | PASS |
| C8 | Same model, effort, situation and context; only instructions differ; hashes; changed source refuses | Unit and route tests; inherited effort override dropped for isolated calls | `tests/harness-compare-unit.mjs`, `tests/harness-compare-fixes.mjs` | PASS |
| C9 | Paired parts, plain verdict, errors, summary, no single score | Older answer-key checks never decide (D6) | unit + UI tests | PASS |
| C10 | Both responses readable; history survives restart | New app instance reads records back; interrupted state | route + UI tests | PASS |
| C11 | No shell, no client paths or commands, answer files never in the prompt, repo untouched, tool-less isolated calls | Tested; guards unchanged and passing | route, unit, wiring tests; `tests/guards.mjs` | PASS |
| C12 | Tests never launch a real model | Stub runners and a fake CLI only; locator injected | `tests/harness-compare-wiring.mjs` | PASS |
| C13 | Plain outcome language | Owner read of the page strings | UI tests, read by orchestrator | PASS |
| C14 | Older checks labeled, never the only signal | Label and verdict rule tested | unit + UI tests | PASS |
| C15 | Gate checks pass | Targeted close tests pass; guards group passes; offline group passes except `tests/roots-live.mjs`, which fails the same way on `origin/main` | close records; local runs | PASS with that known failure |
| C16 | Real local discovery read-only, no paid call | Done in a temp home with copied roles; zero model calls | orchestrator run | PASS |

## Open checks (not run, not authorized)
- One live call to confirm `--setting-sources=` keeps the global CLAUDE.md out of comparison calls.
- A look at the page in a real browser.
