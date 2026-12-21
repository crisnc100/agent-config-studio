# Fix round 1 — review 2026-12-21-12-57-59-4b8813 (astra; security pass mythos: 0 findings)

Same checkout, branch, plan, OWNS, MUST NOT TOUCH (D1–D7 in the owner's words in plan.md; frozen review test; never weaken a test; test edits in their own test-only commit naming each assertion and the behavior it guards), CHECKS and STOP as brief-phase1.md. Full report: `reviews/2026-12-21-12-57-59-4b8813/code-review.md`. Fix the real cause of each finding below, nothing else (the two LOW findings f6, f7 are filed; do not touch them).

## DONE MEANS

**f1 (MEDIUM 28/100, harness-view.js ~813)** "Reopening a comparison can bypass the changed-file warning. The saved step is restored before the source reload finishes. If the file changed, loadSource updates the baseline and renders its warning inside hidden step 2 … obtaining a Start button without seeing the warning. If the file now equals the draft, the page instead stays on step 4 with Review disabled and no visible explanation."
Goal: on reopen, the restored step is decided only after the source reload has finished; when the file changed under the draft (`moved`) or the edit no longer differs from the current text, the page lands on step 2 where the notice is visible. No Start is reachable before that. The preview-time changed-file guard (warning + "Back to edit" in step 4) keeps working as now. Add reopen tests for both cases (file changed under the draft; file now equals the draft).

**f2 (MEDIUM 15/100, ~782)** "Choosing a different instruction source leaves Next enabled against the previously loaded source while the new GET is pending … A failed request also leaves the previous source eligible to advance."
Goal: while a source is loading, Next on step 1 is disabled; a response for a source that is no longer the one last chosen is ignored; step 1 is met only when the chosen source loaded successfully. The pressed pill and what Next allows always agree. Drafts per source stay intact. Test: pick another source with a delayed response → Next disabled until it lands; a failed load → Next stays disabled for that choice.

**f3 (MEDIUM 30/100, tests/harness-ui.mjs:121, :182)** "The revised tests dropped two existing behavior checks. The reviewer assertion no longer checks its 'reviews code' note, and the Experiments assertion no longer checks that Try a change is available there."
Goal: restore both: the reviewer role's note "reviews code" alongside its selection mode, and the Try a change button present while Experiments is selected. Test-only commit.

**f4 (MEDIUM 15/100, ~525 and ~680)** "The request disclosure and picker tooltip both use the shortened API title … the longer request [is supplied] separately. A multiline request therefore loses its remaining instructions in both places."
Goal: the on-demand request (Experiments disclosure, picker tooltip) shows `s.request || s.title`. Check which payloads carry `request` (`/api/harness` `scenarios.comparable` and `/api/harness/scenarios`) in `lib/harness-scenarios.js`/the route; do not change server code — if one payload lacks `request`, fall back to title there and report it. Add a fixture with a multiline request distinct from its first-line title.

**f5 (MEDIUM 15/100, ~908)** "Historical comparison results lose the original scenario title when hcName substitutes a local name or truncates a long title. The result page has no disclosure for the stored title."
Goal: the result heading keeps the short name; the recorded `sc.title` is available on demand (small disclosure or a line under the `hcWhere` line) whenever it differs from the display name. Test with a result whose title differs from its display name.

## Commits
Code fix commit(s) first, then the test-only commit(s), then append to `builds/harness-simplify/log.md` (`git add -f`). Report commits, each CHECK (all 13 from brief-phase1.md plus the frozen-file diff) with exit status and result line, and the sibling-check list, word for word as before:

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
