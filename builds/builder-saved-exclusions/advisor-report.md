## 1. SCOPE VERDICT

**Right-sized** — the direction is correct and smaller than the plan implies: the core is about ten lines in `lib/roles.js`, but the plan misses one integration point that can take every role down (family removal), and one rollout fact.

## 2. ADVISORY

I ran `tests/roles-pick.mjs` as a baseline (15/15 pass) and changed nothing.

**Core change: keep it in `lib/roles.js` only**
- **Schema:** add `exclude` to `PICK_KEYS` (`lib/roles.js:55`) and validate it in `checkBuilderPick` (`lib/roles.js:116-127`).
- **Union:** merge `policy.exclude` with the invocation list inside `pickBuilder` (`lib/roles.js:663-670`), not in the CLI. `selectBuilder` then needs no change.
- **No logic change in `bin/model-id.mjs`:** it already passes `exclude` through at line 282.
- **No change in `lib/roles-panel.js`:**
  - `setRole` carries `pick` whole (`:272-276`) and `rolesView` returns it whole (`:381`).
  - The stale guard fires on any `pick` (`:81-83`).
  - `resolverStale` is a byte comparison (`:67-73`), so the merged-main resolver you just installed is automatically stale against B's `roles.js`.
  - The stale-resolver half of B1 is therefore already met; add one assertion and no code.

**Decision 1 — schema**
- Accept a list of family-name strings, each checked with the existing `family()` helper.
- Refuse duplicates with the existing "names a family twice" wording; allow `[]`; refuse `null`, as the other pick keys do.
- Do not require membership in `use`:
  - `design` doesn't (`public/app.js:5269-5272`, `tests/builder-settings.mjs:164`).
  - CLI `--exclude` doesn't (`lib/roles.js:660`).
  - `acs packs install --set-role` rewrites `use` on its own (`lib/packs.js:1128-1129`), so a membership rule would let a lineup edit invalidate the whole file.
- No new `LIMITS` key; uniqueness plus known-family already bounds the list.

**Decision 2 — no design/exclude cross-validation**
- The design preference is looked up in `eligible` (`lib/roles.js:639`), which is already filtered at `:620`.
- An excluded design family simply falls through to the mode; `tests/roles-pick.mjs:108` shows this for per-call exclusions.
- One saved-list case per mode is enough.

**Missing from the plan: the family-removal guard**
- `heldBy` in `lib/models-panel.js:443-444` lists `pick.design` but would not list saved exclusions.
- `removeFamily` (`:484-492`) could then delete a `families.json` family the list names.
- `checkRoles` would then fail on an unknown family, and `resolveMembers` (`lib/roles.js:437`) refuses every role, not just builder.
- Add the exclusions to `heldBy`, including the unset-builder path as `design` does, and extend the test at `tests/builder-settings.mjs:164`.

**Decision 3 — the real writer integration points**
- **`public/app.js`, three spots:**
  - The draft (`:5309-5312`) needs an `exclude` field.
  - The save gate (`:5449`) would silently drop an exclusion added to a never-saved, ordered pick.
  - The payload (`:5457`) rebuilds `pick` from three fields and drops the rest.
- **Control:** copy the `avoidPicker` pattern (`:5632-5653`): checkboxes for lineup families plus any saved exclusion outside the lineup, so a save never drops one. Repaint it where `paintDesign` is called (`:5383`).
- **Collapsed row (`:5201`):** append the exclusions to the hint. Otherwise Neon shows as a normal chip under "Random per task".
- **`lib/describe.js`:**
  - Add `exclude` to `SCHEMA` (`:47-51`) and to the "omit…" sentence (`:65`).
  - `parseProposal` only restores `pick` when the reply omits it entirely (`:164`). A reply that changes the mode would drop a key the model was never told about.
  - A prompt fix is enough; cut any per-key merge logic, since the proposal is previewed as a diff.
- **`guideText` (`lib/roles.js:773-785`):**
  - Add one line, emitted only when the list is non-empty.
  - Without it the guide says the lineup "includes neon" and every eligible builder gets an equal chance.
  - Emitting it conditionally keeps existing guides byte-identical (`tests/builder-settings.mjs:199-209`), so no installed guide goes stale.
- **Skip reason (`lib/roles.js:621`):**
  - Give saved exclusions their own reason that points at ACS.
  - Keep `explicitly excluded` for per-call ones; it is asserted at `tests/roles-pick.mjs:132` and `tests/build-builder-skill.mjs:471`.
  - The build skill prints the picker JSON when nothing is eligible (`SKILL.md:100-102`), so the reason is the only thing telling the operator where the exclusion came from.
- **`README.md:662-682`:** add one sentence, including that `--role builder` ignores saved exclusions.

**Decision 4 — tests and PR A overlap**
- Extend the three registered test files; add no new test file. That means no `tests/SUITE` row, which removes the only file B would share with PR A.
- For B2, assert `randomIndex` receives the remaining count, following `tests/roles-pick.mjs:89`.
- The `bootPage` harness in `tests/builder-settings-ui.mjs` is the headless proof; its mock already round-trips `fields.pick` (`:23`).
- PR A (`neon-subagent-alias`, `fdb2c71`) so far touches only `builds/neon-subagent-alias/*`. Its predecessor touched `tools/ask-model.mjs`, both build `SKILL.md` files, `docs/neon-builder.md` and `tests/SUITE`.
- B needs none of those: the skills already pass `--exclude` into the picker (`SKILL.md:88-93`). Keep B out of them and still run `git merge-tree` on the real tips.

**Cut**
- A `ROLES_VERSION` bump: `pick` shipped without one, and the stale guard covers it.
- Exclude-must-be-in-lineup validation, and refusing a save that excludes everyone.
- Any change to `--role builder` or `role.use`. The skill refuses a named builder outside the lineup (`SKILL.md:77`), which is why exclusion must stay separate from membership.
- Edits to `SKILL.md` or `docs/neon-builder.md`.

**Rollout facts for after the merge (not B code)**
- Local `main` and the `agent-config-studio-trunk` worktree are at `aef177b`, two PRs behind `origin/main` (`1b05cc9`).
- `lib/roles.js` at `aef177b` has no `pick` support at all (0 references, against 23 on `origin/main`).
- If the live ACS server runs from either checkout, it must be updated and restarted before any pick setting is saved. I did not check which checkout serves it.
- If Neon is first in the lineup, `ask-model --role builder` still returns Neon (`docs/neon-builder.md:65`). No shipped skill calls it, but any ad-hoc caller would break "no live Neon calls".

## 3. QUESTIONS

1. **Who applies the live Random + Neon-excluded setting after merge?**
   - The roles API is strict same-origin (`server.js:618-620`, `:1370-1374`).
   - No CLI sets `pick`; `acs packs install --set-role` sets `use` only.
   - An orchestrator could therefore only do it by forging same-origin headers against the local server, or by B growing a new CLI.
   - **Recommended answer:** Cris clicks it in Models → Roles. It takes under a minute, doubles as the real acceptance check of B3, and keeps a CLI out of B.
