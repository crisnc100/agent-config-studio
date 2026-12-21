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
