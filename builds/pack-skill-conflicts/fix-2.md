# Builder brief: plain `model-id --flavor` shows the avoid list

You are the builder on `/Users/cortega/.t3/worktrees/agent-config-studio-trunk/co-6f311df0-97d9038dfac1a54a`, branch `co/trim-model-guide-fix-packs`, HEAD 1830d23 (PR #168, pushed; review closed at this commit). You built this branch. The architect approved this change for this PR: removing the guide's briefing section must not leave the operator's avoid settings invisible. Append your choices to `builds/pack-skill-conflicts/log.md`. You never push, open a PR, merge, or run reviews, grades or other models.

## DONE MEANS

- Plain `model-id --flavor <family>` (no `--json`) prints one extra line `Avoid for: <roles>` (roles comma-and-space joined, in the order saved, the same form the old guide used: `Avoid for: reviewer, investigator`) as its last line, only when the family's merged flavor has a non-empty `avoid` list. A family with no avoid entries prints exactly what it prints today. A family whose only flavor field is `avoid` prints just that line (today it prints nothing).
- `model-id --flavor <family> --json` output is byte-identical to today, including its `text` field. Suggestion: add the line in the plain branch of `bin/model-id.mjs` (~404–406, `else process.stdout.write(f.text)`) or through a small helper in `lib/roles.js` that only that branch calls; do not change `flavorText` itself, because `resolveFlavor`'s `text` (which `--json` prints) is built from it. If you see a problem with that, say so before building.
- `--role`, `--pick`, `--roles`, role validation and Jev behavior unchanged. No enforcement.
- The generated Model guide still contains no "Avoid for" and no flavor text (`guideText` doesn't call `flavorText`; confirm, and the existing `tests/model-guide.mjs` absence checks at ~70, ~101, ~121–123 must still pass unchanged).
- Comments and docs that describe plain `--flavor` match: `lib/roles.js:921–925` (the guideText doc comment) and `tests/model-guide.mjs:~114` comment say plain `--flavor` does not show the avoid list; flip them to say `model-id --flavor <family>` prints the notes and the avoid list. `docs/guide.md:645–646` describes `--flavor` output ("prints what the family is good at, its quirks and how to brief it"): add that it ends with the roles to avoid, when set. Check `lib/commands.md` and `bin/model-id.mjs`'s usage/help text for a `--flavor` description and update it the same way if one exists. Check the pack skills' `--flavor` sentences need no change (they say "read model-id --flavor"; that stays true).
- Tests: add assertions (in `tests/roles.mjs`, beside the existing avoid block ~240–252) that plain `--flavor` prints `Avoid for: builder, nobody` as its last line for grok with avoid `['builder','nobody']`, omits any `Avoid for` line for a family without avoid entries, and that `--flavor --json`'s `text` has no `Avoid for` line. The existing assertion at `tests/roles.mjs:247` ("--flavor text is unchanged by avoid") directly conflicts with the approved outcome: change it to assert the old text followed by the avoid line, and rename it accordingly. That is a change to an existing assertion: it goes in a test-only commit whose message names it and what it still guards (the brief/likes/quirks lines unchanged and in order). Prove the new checks: remove the avoid line from the code, run `node tests/roles.mjs`, see them fail, restore it.

## READ FIRST

- `bin/model-id.mjs:402–406` (plain vs json `--flavor`), `lib/roles.js:865–882` (`resolveFlavor`, `flavorText`), `tests/roles.mjs:240–252` (the avoid block; it uses `tempHome`, `now`, `json` helpers and `ROLES.flavor.grok`).
- Approved by the architect for PR #168; the test-change rule applies to `tests/roles.mjs:247` (own commit, test files only).
- `models-layout-ui.mjs` mentions an installed model-id going stale ("Run: acs install-model-id"): check whether `model-id` on PATH is a copy of `bin/model-id.mjs` that needs reinstalling to pick this up; report it, don't reinstall.
- Gate tests: `node tests/roles.mjs`, `node tests/model-guide.mjs`, `node tests/builder-settings.mjs`, `node tests/models-layout-ui.mjs`, `node tests/audit.mjs`; packs group `node tests/run.mjs packs --jobs 4` (the packs CI step watches `bin/model-id.mjs`).

## OWNS

`bin/model-id.mjs` (plain `--flavor` output and its help text only), `lib/roles.js` (a new helper for the plain line if you use one, and the comment at ~921–925), `lib/commands.md` (only a `--flavor` description), `docs/guide.md` (the `--flavor` description), `tests/roles.mjs`, `tests/model-guide.mjs` (the comment only), `builds/pack-skill-conflicts/log.md`.

## MUST NOT TOUCH

`packs/review-gate/tests/review.test.mjs` (frozen). `flavorText`'s output, `--json` output, `--role`/`--pick`/`--roles` behavior, `guideText`. No assertion other than `tests/roles.mjs:247` changes; the model-guide absence checks stay as they are. Never weaken a test. No new dependencies.

## CHECKS

Foreground, long enough timeout; report command, exit, result lines:
- `node tests/roles.mjs`, `node tests/model-guide.mjs`, `node tests/builder-settings.mjs`, `node tests/models-layout-ui.mjs`, `node tests/audit.mjs`
- `node tests/run.mjs packs --jobs 4`
- `HOME=$(mktemp -d) node bin/model-id.mjs --flavor opus` before/after shows no change for a family without avoid entries (or compare against `git stash`-free means: run the HEAD version from `git show HEAD:bin/model-id.mjs`, only if it runs standalone; otherwise the tests cover it).
- The proof run above (avoid line removed → new checks fail → restored; `git diff` shows only the intended edits before commit).

Commit in this order:
1. Code and docs: `bin/model-id.mjs`, `lib/roles.js`, `docs/guide.md`, `lib/commands.md` if changed, and `builds/pack-skill-conflicts/log.md` (`git add -f`; `builds/` is gitignored but tracked). Subject: `model-id --flavor prints the family's avoid list in plain text`.
2. Test files only: `tests/roles.mjs` and the `tests/model-guide.mjs` comment. The message names the changed assertion at roles.mjs:247 and what it still guards, and each added assertion.

## STOP

Before editing, compare the outcomes with the existing tests; if they conflict beyond `tests/roles.mjs:247`, stop even if a workaround exists, and name the outcome, the test and the rule you recommend. Also stop for an edit outside OWNS, and for new decision logic (a new guard, matcher or rule, not a correction to existing logic): propose it and I decide, preferring the simpler fix; a question of intent or scope goes to the architect through me. Putting an existing check on a sibling path of an owned file is not new decision logic.

Callbacks only for: a STOP above; a choice this brief does not determine; a deviation from it; a check failing twice on the same step; a scope or architecture decision; completion. Each callback carries your recommended answer. Report at completion: commits (sha + subject), each check's result, sample plain output for a family with and without avoid entries, the proof run, the installed-model-id finding, and the sibling check list.

Before your last commit, list each check, guard, rule or output you added or changed. For each, name every other path that reaches the same data or state (other entry points, early returns, feature switches, other callers, the same pattern elsewhere) and the code that consumes it. Mark each: applied; not needed, with the reason; or not handled. Fix what is inside this brief's scope and report the rest. Do this once and put the list in your report.
