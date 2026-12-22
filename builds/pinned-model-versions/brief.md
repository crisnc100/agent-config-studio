# Builder brief: separate model versions

You are the builder (Opus, medium). Work in this checkout, on branch `co/pin-model-role-versions`. Read `plan.md` beside this file first: its outcome, D1 and D2 (Cristian's words) and A1–A8 are the contract. Commit at the end; never push, open a PR, merge, or run reviews, grades or other models, and start no subagents. Never touch the real `~/.agent-config-studio`, `~/.claude` or other home config, never run `acs install-model-id`, and make no live provider calls. Tests use temp HOMEs.

## What must be true

1. **One rule for "a version of".** A family entry is a pinned version of another family when it does not track, its id's `-`/`.` segments include that other family's name, and they do not include its own name (`opuspinned` = `claude-opus-5-6` → opus; `fable-prev` → fable; `sol-prev` → sol). It belongs in `lib/models.js`, which must stay standalone and typechecked.
2. **Limits (`lib/roles.js`).** `pausedBy`: a pause naming a family also holds a member whose id contains that family's name as a segment; a pause naming the saved version holds only that one. `familyUsage`: a Claude `weekly_scoped` window with a `model` also counts for a member whose id has that model name as a segment. Today both compare only the entry's name, so a pinned version slips past them. Leave `--exclude`, saved picker exclusions and vendor logic exact.
3. **View (`GET /api/models` rows).** Each row says which family it is a version of (or null), and a family that is not itself a version lists its known versions: visible catalog models of that family and vendor, plus the shipped default id and the current id, deduplicated, each with id, display name when known, and the entry already holding it, if any. Newest first. Nothing hardcoded.
4. **Save (new strict same-origin POST route, writer in `lib/models-panel.js`).** Takes family, id, name and confirm. Writes one `families.json` entry with `track: false` through the existing `serialized`/`commitFamilies` path, in one write, history included, all other bytes kept. Reuses `warningsFor` and the confirm round-trip (e.g. a Claude Code minimum version). Refuses, writing nothing: a family that is itself a version; an id not in that family's known versions; a name `familyEntryProblem` rejects, already in the registry or hidden in families.json, or offered as a family by any readable list; an id another pinned entry already holds (name that entry). Saving the family's current id is allowed: that is how you keep 5.5 before accepting 5.6.
5. **Models UI (`modelDetail` in `public/app.js`).** Under the id edit row of a family: a version select (name and id; mark current, default and already saved), a name field prefilled with a free `<family>pinned`-style name, and **Save as separate version**, with one sentence saying the family keeps its own id and the saved version is picked in Roles. Default to a version that is neither current nor saved when there is one. Drafts survive repaints as the id draft does. Rows that are versions say so under "Set by" ("saved version of opus" for a families.json one; shipped `-prev` rows keep "default"/"your override"), show no save form, and a families.json one shows no Unpin, since its name is on no list to follow. Remove keeps its server rules; its title must be true for a saved version.
6. **Roles UI.** Wherever a role shows or offers a saved version (picks, lineup chips, second opinion, builder fields), its label carries the real version, e.g. `Opuspinned (Opus 5.6)`, falling back to the id; titles keep the id. In the per-model row, a model whose family has another entry (the family itself or a version of it) gets a version select: "follow opus (Opus 5.5)" or the saved versions. Changing it swaps the entry in place in the order and carries its own effort across; an entry already in the lineup cannot be chosen twice. If no version is saved, one short note there or by the picks says where to save one.
7. **Docs.** `docs/guide.md`: the synced-families section, the roles section and the pause section, briefly, in present tense. The user must learn: how to save, use, switch back, remove, and that a family's pause and model limit cover its pinned versions.

These are requirements on behavior; the code shape is yours. Say so before building if one is wrong. Match existing patterns, keep it small, no framework, no new dependency. Comments only for a constraint or trap the code cannot show.

## Scope

Editable: `lib/models.js`, `lib/models-catalog.js`, `lib/models-panel.js`, `lib/roles.js`, `lib/roles-panel.js`, `server.js`, `public/app.js`, the stylesheet it uses, `typecheck/` if types need it, `docs/guide.md`, `tests/SUITE`, and new test files. Report any other edit you need.

Protected: `packs/review-gate/tests/review.test.mjs` (frozen) and every existing test: change none. If one conflicts with a requirement, stop and name the test, the outcome and your recommendation. No roles.json or families.json schema change; no change to shipped ids, roles or user selections.

## Tests

Add `tests/models-versions.mjs` (tag `ci:offline` in `tests/SUITE`, beside the other models tests) and a UI one if the DOM harness used by `tests/roles-ui.mjs` / `tests/models-layout-ui.mjs` calls for its own file. Cover A1–A7: go through the real server routes and real `bin/model-id.mjs` child processes in temp HOMEs with fixture catalogs; check every opus role, both directions, reset/accept/sync, each refusal leaves the file's bytes alone, in-use removal, each pause and usage case (including that a scoped window for one model does not hold another), and drive the UI for save, switch in place and switch back, checking the payload sent.

## Checks to run (foreground, long enough timeout)

`node tests/run.mjs ci:offline --jobs 4` (read `tests/run.mjs` for the exact form; run any affected file it leaves unrun directly), `node tests/run.mjs` for the guards group, the repo's typecheck as CI runs it (`.github/workflows/ci.yml`), and directly: your new files, `models-panel`, `models-families`, `models-layout-ui`, `models-fable-prev`, `roles-ui`, `roles-pick`, `roles-role-pick`, `roles-pause`, `pause-routes`, `ui-words`, `ui-clarity-f`, `ui-clarity-g`, `suite-coverage`. Report each command, exit status and result counts, and anything not run. Never run `packs` close or review commands.

## Come back when

A stop condition above applies; the brief does not settle a choice you must make; you need to deviate or edit outside scope; a new guard or rule beyond these is needed; a check fails twice on the same step; or you are done. Always with a recommended answer. Settle anything the repo answers yourself.

## Before the last commit

List each check, guard, rule or output you added or changed. For each, name every other path to the same data (other entry points, early returns, other callers, the same pattern elsewhere) and its consumers, marked applied, not needed (why) or not handled. Fix what is in scope. Put the list in your report, with the commits and the choices you made.
