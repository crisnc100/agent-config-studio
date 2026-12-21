# Build log — Simpler Harness page

## Phase 1 — Harness tabs

Commits: 3ab5eee7 (code), 3fec765f (tests only).

### Choices
- **Only the active tab is drawn.** Switching tabs repaints from `HV.data` (one GET per open); the inactive tabs are not in the DOM. Keeps the page short and matches "redraws from the data already read".
- **Tab links via the harness route's `match` + `moved`** in app.js: `#harness(/configuration|/experiments)?`. `moved` compares the hash's tab to `HV.tab`, so a typed tab link while on the page reopens on that tab; tab clicks use `replaceState` and never trigger it. An unknown `#harness/<x>` is not a tab and lands on Home like any unknown link.
- **Sidebar click keeps the current tab** when already on a harness tab (it reads `location.hash`), the same as Tools keeps its section; from any other page it opens Overview.
- **"Try a change" lives in the tab header on every tab**, right-aligned beside the tabs. On Experiments it is directly above the panel, so the panel does not repeat it; the panel starts with the scenarios.
- **Tabs are buttons** with `role="tab"`/`aria-selected` like `toolsHead`; focus is put back on the chosen tab after the repaint. No arrow-key roving (Tools has none either).
- **Disclosures are native `<details>`** (`hvMore`): roles, recent-activity Details, each scenario, Manage scenarios.
- **Unreadable log notice**: the per-log "could not be read" badge sits inside Details, so a `notice warn` naming those logs is also shown outside, per the brief's "every warning stays visible".
- **Recent counts** are a wrapping grid (`minmax(min(100%, 200px), 1fr)`), one column at phone width.
- **Scenario list replaces `hcScenarioTable`** (only the Harness page used it). Summary: display name, ready badge, `hcWhere` (folder · case · short commit). Details: request, folder, case, full commit, files given, answer key.
- **`hcName` fallback** cuts the request to the last word boundary within 71 characters, trims trailing punctuation, appends "…". Names are keyed by case id only, as the brief says; `hcWhere` beside each name tells same-case scenarios apart.
- Compare picker, plan and results still show raw titles: phase 2.

### Sibling check
- Tab route (`match`/`moved`): `viewForHash` is the only consumer; `routeHash` calls `moved`. Compare's regex is distinct (`/compare`), and harness is listed first so order is safe. MOVED_HASHES has no harness entries. Applied.
- `HV.tab` from `location.hash`: entry points are sidebar (`navButton` → `openHarness`), hashchange/cold (`routeHash`), and `hcFolders` after add/remove on the Experiments tab (`openHarness()` keeps the tab via the hash). Applied.
- "Back to Harness": both copies (setup, results) changed; no other `#harness` links in `public/`. Applied.
- `hcName`: only the Experiments list uses it. The compare picker, plan, calls table and results are left for phase 2.
- Warnings outside disclosure: low counts, damaged eval log, unreadable log (recent); `sc.why` and latest-run incomplete (Experiments, outside Manage); `addedWhy` (Configuration, no disclosure). Applied.
- Roles error: the roles part draws no `<details>`; the workflow context still gets `rolesError: 'unavailable'`. Applied.
- Failed read: no tabs and no Try a change, as before (the old page drew no scenarios section either). Not changed.

## Phase 2 — Step-by-step comparison

Commits: 5cd74aa6 (code), 2e238a27 (tests only).

### Choices
- **Build all four steps once, hide all but the current one**, as the brief suggested. No step re-renders, so `forget()`, the drafts, the stale-plan `rev` check, the changed-file reload and the five-limit `sync()` run unchanged. `forget()` also refreshes Back/Next.
- **What each step needs**: step 1 needs a loaded source that is still offered; step 2 needs an edit that differs from the current text; step 3 needs at least one pick; step 4 is the end. On reopen, the page goes back to the first step whose need is no longer met, or stays on the saved step if none. This uses HC's saved text and picks, which are pruned to the scenarios that are still ready before the check runs.
- **Back is hidden on step 1 and Next is hidden on step 4**, not disabled. The step strip only shows where you are; you can't click it.
- **Step 1 moved the editor into step 2.** Source pills stay in step 1 and `loadSource` still updates their `aria-pressed`. With exactly one source it loads on its own, so Next is enabled as soon as it arrives.
- **The raw request in the picker is a `title` attribute** on the display name, not a disclosure. A `<details>` inside the checkbox's `<label>` would mix the two click targets. Keyboard and touch users can still read the full request on the Experiments tab's per-scenario disclosure.
- **The model line is built from `HC.family`/`HC.effort`.** The defaults are unchanged (first runnable family; medium when offered; "its default" for a model with no effort setting). It redraws when either select changes. The selects and the judge note sit under a closed "Change" disclosure. With no runnable model, the warning shows, with no model line and no Change.
- **The choices summary** on step 4 reads "<instructions label> · N situations" and is filled in each time a step is shown.
- **Changed-file guard**: the wording is "Check your edit in step 2, then review the plan again." and it has a "Back to edit" button that goes to step 2.
- **Step headings** have `tabindex="-1"` and get focus after Back/Next/Back to edit. Their focus outline shows only for keyboard focus.

### Sibling check
- Next's "met" rule against `ready()` (the Review gate): `ready()` is unchanged and still gates Review. Next's rule asks for less per step, and Review still asks for everything, including a model. Applied.
- Show/hide: every path that changes a choice goes through `forget()`, which calls `nav()`. That covers `loadSource` (pill click, auto-load, reload after a changed file), textarea input, checkbox change, and the family/effort selects. The box-level `input` listener only re-checks Review, and `forget()` covers Next. Applied.
- Reopen: `hcFolders` add/remove reopens the page through `openHarnessCompare()`, as does hash navigation. Both rebuild and fall back to the first unmet step. Covered by the reopen test. Applied.
- `hcName` in the compare flow: the picker, `hcPlanView`'s `named()` (calls table and truncation notes), and `hcScenarioResult` headings. The result page's `hcWhere` line is kept. The past-comparisons table shows the source label and a count, with no scenario names, so it was not needed there.
- "Above" wording: the changed-file plan warning is fixed. The editor's own "changes below" notice is still correct, because the diff sits under the box in step 2.
- Results page Back: it still goes to `#harness/experiments` (phase 1). Not changed.

## Fix round 1 — review 2026-12-21-12-57-59-4b8813

Commits: c094d5a9 ab30ef20 (code, then tests only). f6 and f7 (LOW) are filed and were not touched.

### Choices
- **f1**: the page always opens on step 1 and restores the saved step only after the reopen load resolves. It moves forward until it reaches the first unmet step and never passes the saved one. A file that changed under the draft caps it at step 2. If the user clicks while the load is pending, the restore is skipped (it checks that the page is still on step 1).
- **f2**: there are two page-local flags, `loading` (the source last chosen) and `loaded`. Step 1 needs `loaded && !loading`. The pressed pill moves when the source is chosen, not when it lands. On a failed load, the pill stays pressed and Next stays off, while the previous source's text and draft stay as they were. An answer for a source that is no longer chosen returns null, so the preview guard only shows its warning; it never ran a stale reload.
- **f4**: `s.request || s.title` is used in the Experiments disclosure (`.hc-request`, pre-wrap) and in the picker tooltip. Both payloads come from `listScenarios` (lib/harness-scenarios.js:149), which sends `request` up to 4000 characters, so the server needed no change.
- **f5**: the "Recorded as: <title>" line appears only when the recorded title differs from `hcName(sc)`.

### Sibling check
- Step 1's rule (`loaded`/`loading`): every caller of `loadSource` goes through it: a pill click, the single-source auto-load, the reopen load, and the preview's changed-file reload. Applied.
- Ignoring superseded answers: on success and on failure, both return null. The preview guard's `await loadSource` still shows its warning after a null. Applied.
- The restore on reopen: the only place a saved step is restored. A reopen from `hcFolders` and one from a hash change both go through it. Applied.
- `request` on demand: the Experiments disclosure and the picker tooltip are applied. The plan view and result page get no `request` from the API: the plan's scenarios carry a title only, and the results keep `title`, which f5 covers. Not handled there, because there is no data to show.
- The recorded title: shown on result headings only. The plan uses live scenarios, whose full request is in step 3's tooltip. Not needed in the plan.

## Fix round 2 — offline CI: no details/summary folds

Commits: cdc3b01d (code), 9ab0cff7 (tests only).

### Choices
- **`hvMore(head, [closed, open], { cls, key, open })` returns `{ box, body }`.** The head (role line, scenario name/ready/where) and a `btn ghost hv-more-btn` sit in `.hv-more-head`, always in view; the body is a sibling `.hv-more-body` with the `hidden` attribute. The button carries `aria-controls` (a per-page counter id) and `aria-expanded`. Toggling only flips `hidden`, the label and `aria-expanded`; nothing repaints, so focus stays on the button and the ring is the global `:focus-visible` one.
- **Labels**: roles, recent activity and each scenario "Details" / "Hide details"; both Manage scenarios "Manage scenarios" / "Hide scenario folders"; the model "Change" / "Done".
- **Open state is kept while the page is open** (`HV_FOLDS`, keyed role:<name>, recent, scenario:<id>, folders, compare-folders, change). Only a hand toggle is stored; until then the default applies, so Manage scenarios still opens with no folder and closes once one is added.
- **CSS**: the two `summary` rules and the `.hc-change` child margin are replaced by `.hv-more-head`, `.hv-more-btn`, `.hv-more-body` (wraps, no fixed widths).
- **Offline suite run in a clean clone.** In this worktree `tests/no-personal-paths.mjs` fails on the gitignored `reviews/` run logs left by the review (every hit is under `reviews/`); a fresh clone of the branch has none and passes all 171 files.

### Sibling check
- No `<details>`/`<summary>` built anywhere in `public/*.js` after the change (grep); the only "summary" left is the results section's `data-part="summary"`. Applied.
- All six `hvMore` callers converted: roles, recent Details, Experiments Manage scenarios, each scenario, compare step 3 Manage scenarios, compare step 4 Change. No other caller. Applied.
- Warnings stay outside the bodies: recent-activity notices, `sc.why`/latest-run notes, the no-model warning (before the Change fold), the model line (outside). Applied, asserted in view.
- Roles error path draws no fold. Applied, asserted.
- Repaint paths that rebuild folds: tab switch (`HV.data`), `hcFolders` add/remove via `openHarness()`/`openHarnessCompare()`, hash reopen. All read `HV_FOLDS`. Applied; tab switch asserted.
- `.hv-more[data-part=…]` and `.hc-scenarios + .hv-more` CSS still match the new wrapper. Applied.
- The fold ids are unique per page (module counter), so `aria-controls` never collides across repaints. Applied.

## Fix round 3 — slice review 2026-12-21-13-32-28-a68351

Commits: c30ff64e (code), 5f961ce6 (tests only). f2 and f3 (LOW) are filed and were not touched.

### Choices
- **f1**: when the preview finds the file changed and the reload succeeds, `show(2, true)` runs, whatever step is on view. Steps only move one at a time, so the way back to Review passes step 2 by Next. The step-4 warning is kept: it still holds true when the user gets back there, and a changed choice clears it through `forget()` as before. A reload that fails or is replaced by a newer choice (`loadSource` returns null) does not move the page.
- **f4**: the no-model check moves from the empty-state case into its own case with a ready scenario, reaching step 4. The empty-state no-folder and no-scenario checks are unchanged.

### Sibling check
- Moving to step 2 after a reload: the preview's changed-file path is the only place the preview reloads. The reopen restore already caps at step 2 when `moved` (fix round 1). A pill click and the single-source auto-load are user-started and happen on step 1. Applied; not needed elsewhere.
- The step-4 warning and "Back to edit": still drawn after the move; Back to edit still goes to step 2. Applied.
- Hidden-step text in tests: the new no-model case checks the warning is in view on step 4. Other compare tests that read `p.text` of hidden steps check content, not visibility, and were outside this brief. Not handled.
