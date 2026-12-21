# Fix round 2 — offline CI failure on PR #178 (tip 133a6c73)

Same checkout, branch, plan, OWNS and STOP as `brief-phase1.md`. MUST NOT TOUCH also as there: D1–D7 in the owner's words in plan.md, the frozen review test, never weaken a test, test edits in their own test-only commit naming each changed assertion and the behavior it still guards.

## The failure
CI's `offline` job fails in `tests/ui-words.mjs`, reproduced locally with `ACS_SUITE=offline node tests/ui-words.mjs`: 599 passed, 1 failed:
`FAIL no data-fold style is left (summary / details) — .hv-more summary | .hv-more summary:focus-visible`.
Behind that guard is a standing owner rule, quoted in `tests/ui-words.mjs` ~680: "Cris: no triangles anywhere (PR G) — no <details>, no summary, no chevron toggle, in any view", plus no arrow glyphs (▸ ▾ ▶ ▼ ◂ ◀ › ⌄) and no `.chev`/`.fold` toggles. Our `hvMore` folds are `<details>/<summary>`, so they break that rule app-wide, not just the CSS check.

## DONE MEANS
1. No `<details>` or `<summary>` element is created anywhere in `public/harness-view.js`, and no CSS rule in `public/styles.css` targets `summary` or `details`. Do not rename selectors or restructure to dodge the guard: the elements themselves go.
2. Every place `hvMore` is used today shows/hides with the app's existing disclosure-button pattern instead: a real `<button type="button">` of an allowed kind (`btn ghost`, as Home's "Show all N" / "Show fewer" at `public/app.js` ~4561 and the Models role row's Edit/Close at ~5339), with `aria-expanded` kept in step with the state, `aria-controls` pointing at the body's id, and the body hidden with the `hidden` attribute (as `glossTip` at `public/app.js` ~21–35). No chevron, no `.chev`/`.fold` class, no arrow glyph. The text says what it does (e.g. "Details" / "Hide details", "Manage scenarios" / "Hide scenario folders", "Change" / "Done"; your wording, short and plain).
   The places to convert: roles in Overview (~190), recent activity Details (~369), Manage scenarios on Experiments (~429), each scenario's on-demand facts on Experiments (~522), Manage scenarios in step 3 (~706), Change model in step 4 (~750).
3. The approved simplification stays exactly as now: the same things are collapsed by default and opened on demand. Manage scenarios is open by default when there are no folders. Every warning stays outside the folds. Roles still show one compact line each. A scenario's name, ready state and where-line stay visible while its facts are collapsed.
4. Keyboard and focus: the toggle is a native button (Enter and Space work), focus stays on it after toggling, and its focus ring is the existing `.btn` one. Don't add a separate focus rule for a summary.
5. Open state: while the page is open, a fold you opened keeps its state across a re-render where cheap (tabs already re-render). That is optional; say what you chose.
6. Run the whole offline CI group locally, not just the harness files. Our earlier checks missed `ui-words` because it was not in the list.

## Tests
Update `tests/harness-ui.mjs` and `tests/harness-compare-ui.mjs` in their own test-only commit. The selectors `details[...]`, `.open` and `summary` change to the button and body. Every behavior they check keeps an assertion: closed by default, opening shows the content, Manage scenarios open with no folder and closed with one, warnings outside the folds, a scenario's summary line visible while closed. Add assertions that toggling flips `aria-expanded` and `hidden`, and that the harness and compare pages contain no `details` or `summary` element. Do not edit `tests/ui-words.mjs`.

## CHECKS (foreground; report each command, exit status and result line)
- `ACS_SUITE=offline node tests/ui-words.mjs`
- `ACS_SUITE=offline node tests/run.mjs offline --jobs 4` (the CI offline job; report its totals and any failing file)
- `node tests/harness-ui.mjs`, `node tests/harness-compare-ui.mjs`, `node tests/harness-compare-fixes.mjs`, `node tests/shell.mjs`, `node tests/reshape-nav.mjs`, `node tests/suite-coverage.mjs`
- `git diff --stat main -- packs/review-gate/tests/review.test.mjs` must be empty.

Commit order: code commit(s), then the test-only commit(s), then append to `builds/harness-simplify/log.md` (`git add -f`). Never push, open a PR, or run reviews, grades or other models.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
