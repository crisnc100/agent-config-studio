# Simpler Harness page

**Outcome.** The Harness page fits on a few screens behind three tabs (Overview, Configuration, Experiments), experiments are found at once, and trying a change walks through four short steps, with every detail, link and safeguard still reachable.

**Shape.** One PR from main 494d9a69 on `co/simplify-harness-experience`, worktree `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-bd088d39-5c2882824fa77a75`. One PR because the tabs, the scenario names and the step flow are one coupled screen flow. UI only: `public/harness-view.js`, `public/styles.css`, the route line in `public/app.js` if tab links need it, and the harness UI tests.

## Decisions (owner)

- **D1** Cristian: "too much in 1 page, showing all details, too much text feeling".
- **D2** Cristian: "yes lets do that, use opus again and dont over engineer it" — approving the proposal below.
- **D3** (approved proposal) Within Harness use Overview, Configuration, Experiments tabs; no new sidebar item. Compact overview with a clear visual workflow and selectable step details, concise recent activity, compact expandable roles. Instruction files and pack/install detail move to Configuration. Experiments groups scenarios, past comparisons/results and a clear start action; folder controls sit under "Manage scenarios".
- **D4** (approved proposal) The six local cases get short, faithful display names; others get a good fallback; raw titles, path, hash and metadata on demand.
- **D5** (approved proposal) Trying a change reveals step by step: choose source → edit proposal → select scenarios → preview and run. Existing model/effort defaults, customization tucked away but visible before running. Drafts survive going back; preview safeguards and an explicit start stay.
- **D6** (approved proposal) Keep existing deep links, details, history, functionality, keyboard use and responsive styling. Trim prose; use existing ACS visual language and components.
- **D7** (approved proposal) No framework, new backend, API, data, scenario edits, model runs, or extra features. No hosting, end-to-end or paid runs; existing DOM tests only. `tests/review.test.mjs` (review gate) stays frozen.

## Agent defaults (orchestrator choices, changeable)

- **A1 Tabs** use the Tools page's tab bar (`toolsHead`, app.js ~1910: `mem-tabs`, `role="tablist"`, `aria-selected`). Suggested links: `#harness` = Overview, `#harness/configuration`, `#harness/experiments`; "Back to Harness" from a comparison goes to Experiments.
- **A2 Display names** (by case id; fallback is the scenario's own title, else the case id in words):
  covering-close "Partial close and a text-only follow-up"; pr-facts-folds "Deferred findings hidden in a fold"; projectvista-roof "ProjectVista porch roof fit"; proportionate-review "Lighter review for low-risk PRs"; revert-tests-stop "Stop when a fix conflicts with tests"; tier-early-return "Merge tier misses text-only follow-ups".
- **A3 Test changes** to the harness UI tests that pin the old layout (section order, step titles) are authorized, in their own test-only commit naming each changed assertion and the behavior it still guards; never weakened.

## Builder

Record: `{"family":"opus","id":"claude-opus-5-5","effort":"medium","mode":"explicit","reason":"operator named this builder","operatorNamed":true}`. Frame: `NEW_VISUAL_DESIGN=false` (re-layout of a settled design language). Exclusions: none. Route: native Claude subagent sharing this checkout.

Dedicated Grade: **no**. UI-only, reversible, no data written; behavior is checkable with the DOM tests and the owner's read.

## Phases

1. **Harness tabs** — Overview / Configuration / Experiments, display names, Manage scenarios. Pass: C1–C6, C8–C10 for `#harness`.
2. **Step-by-step comparison** — `#harness/compare` progressive steps, model/effort tucked, names in picker/plan/results. Pass: C7, C8–C10 for compare.

## Acceptance criteria

| ID | Expected | Verify |
|---|---|---|
| C1 | `#harness` shows three tabs (Overview, Configuration, Experiments) in a tablist, Experiments and a "Try a change" button visible without scrolling; tabs work by keyboard | harness-ui test; owner read |
| C2 | `#harness`, `#harness/compare`, `#harness/compare/<id>` still open as before; tab links open cold; Back from compare lands on Experiments | harness-ui, harness-compare-ui, nav tests |
| C3 | Overview: roles one line each, expandable to models, effort, selection and note; workflow shows one pack at a time with step details and variant tabs; recent activity as a few counts with details (sources, warnings, check-backs) on demand; warnings never hidden | harness-ui test |
| C4 | Configuration: instruction files (Cursor delivery, Open buttons), loop skills, pack versions, Models/Packs links — all present | harness-ui test |
| C5 | Experiments: start action first, scenarios by display name with raw title/folder/case/hash on demand, past comparisons with Open, practice cases and latest run, folder add/remove under "Manage scenarios" | harness-ui, harness-compare-ui |
| C6 | The six cases show the A2 names; another case shows its title (or case id in words) | harness-ui test |
| C7 | Compare: steps revealed in order with Back/Next; Next disabled until its step is met; going back keeps edit, picks, model; model/effort default shown as one line with a Change control, shown again in the plan before Start; stale-plan, changed-file and five-limit guards unchanged; nothing runs before Start | harness-compare-ui test |
| C8 | Intro and section text shorter than before; no new jargon | owner read of diff |
| C9 | New elements wrap at phone width (no fixed widths, existing tokens) | owner read of CSS |
| C10 | Listed tests pass; frozen review test untouched; test changes in their own commit | commands below |

Checks: `node tests/harness-ui.mjs`, `node tests/harness-compare-ui.mjs`, `node tests/harness-compare-fixes.mjs`, `node tests/harness-compare-wiring.mjs`, `node tests/harness-compare-route.mjs`, `node tests/harness-route.mjs`, `node tests/harness-overview.mjs`, `node tests/harness-overview-fixes.mjs`, `node tests/harness-compare-unit.mjs`, `node tests/harness-registry.mjs`, `node tests/reshape-nav.mjs`, `node tests/shell.mjs`, `node tests/suite-coverage.mjs`.
