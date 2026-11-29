Explicit first named Neon task, qualification pending0/5. Fresh wnew base dece9cc after stale-main repair; all target code/tests present, no Neon launch yet. Builder effort resolved high; served identity unverified. No source edits or live permission probes by orchestrator.

## RED (before production edit)
- Command: `node tests/ask-model-build-evidence.mjs` (exit 1)
- Counts: 10 tests, 8 pass, 2 fail
- Failing tests:
  - `an ERROR reading a missing approvals.md is classified as not-found, not an approval refusal` (exited 4 with `denied: ["read_file: needed an approval"]` and `refusal: "approval-required"`)
  - `an ERROR reading a missing consent-form.txt is classified as not-found, not an approval refusal` (exited 4 with `denied: ["view_file: needed an approval"]` and `refusal: "approval-required"`)
- Passing controls before fix:
  - `real approval-required and consent-required ERRORs still fail the build as approval-required`
  - `mixed missing-file markers keep unchanged deny-rule, permission-denied and explicit DENIED precedence`
- Test-only commit: `e516dc8` (`Test missing approval and consent file errors`, touching `tests/ask-model-build-evidence.mjs` only)

## Source change
- `tools/ask-model.mjs` line 1643 inside `agyRefusal`:
  - Before: `: /approval|consent/i.test(text) ? 'approval-required'`
  - After: `: /approval|consent/i.test(text) && !/ENOENT|no such file|not found/i.test(text) ? 'approval-required'`
- All other branches in `agyRefusal` and their order are byte-identical; no other production files changed.

## GREEN (after production edit)
- `node tests/ask-model-build-evidence.mjs`: 10 passed, 0 failed (exit 0)
- `node tests/ask-model-build.mjs`: 13 passed, 0 failed (exit 0)
- `node tests/ask-model-build-denials.mjs`: 7 passed, 0 failed (exit 0)
- `node tests/ask-model-build-alias.mjs`: 10 passed, 0 failed (exit 0)
- `node tests/ask-model-allow-command.mjs`: 9 passed, 0 failed (exit 0)
- `node tests/ask-model-agy.mjs`: 88 passed, 0 failed, 1 skipped (off-macOS check) (exit 0)
- `node tests/ask-model.mjs`: 364 passed, 0 failed, 1 skipped (live codex check) (exit 0)

## Terminal refusals
- None. All executed commands matched the session allowlist verbatim.

## Weak spots
- A real approval/consent refusal whose text also contains `ENOENT`, `no such file`, or `not found` (e.g., a filename containing `ENOENT` or `not found` with a space) would fall through to `not-found` unless `deny-rule`, `permission-denied`, or `DENIED`/`user denied` is also present.
- Ordinary non-not-found tool errors naming `approvals.md` or `consent-form.txt` (e.g., `EISDIR`, parse/syntax errors) still match `/approval|consent/i` and classify as `approval-required`.
- Permission-denied errors naming `approvals.md` or `consent-form.txt` without missing-file wording still classify as `approval-required` rather than `permission-denied` (still refused, different label).
- `agyBuildActions` only backfills `AGY_DENIALS` from `agyBuildDenials.byStep`, so a missing-file `ERROR` split across separate state/message updates still leaves the build clean but traces as `tool-error` instead of `not-found`.

Seat verification: same final evidence-test bytes on unchanged merged main dece9cc give8pass/2fail; both missing-filename cases fail, realapproval/consent and other-priority controls pass. Fixed source passes all7targeted files independently. Existing test file is an unchanged byte prefix with additions only, test-onlycommit touches onlythatfile. Production is byte-identical to main except the single approval guard. Native build result exits0, completedtrue, servedverifiedfalse, tracecomplete/notruncated,12read_file/4edit_file/12run_command/2manage_task, no refusal label. Initial Neon duration273.001seconds;1call,0fixrounds, no replacement. Mixed realapproval+notfound wording is a builder-reported limitation to assess explicitly in PR review; it is not accepted as harmless by this note.

## Fix round 1 (f1 LOW 7/100, s1 MEDIUM 14/100)

### RED (before production edit)
- Command: `node tests/ask-model-build-evidence.mjs` (exit 1)
- Counts: 16 tests, 12 pass, 4 fail
- Existing 10 tests: all 10 passed unchanged.
- Failing new tests (4):
  - `an approval-required ERROR naming an ENOENT.md path still fails the build as approval-required` (`write_file`: `approval required for /repo/ENOENT.md` returned clean build with `denied: []` and `refusal: "not-found"`)
  - `a consent-required ERROR naming a path with "not found" still fails the build as approval-required` (`write_file`: `consent required for /repo/not found.txt` returned clean build with `denied: []` and `refusal: "not-found"`)
  - `an approval-required ERROR quoting a command with "not found" still fails the build as approval-required` (`run_command`: `approval required for grep -n "not found" source` returned clean build with `denied: []` and `refusal: "not-found"`)
  - `a no-consent ERROR naming a path with "no such file" still fails the build as approval-required` (`read_file`: `no consent for read of /repo/no such file.txt` returned clean build with `denied: []` and `refusal: "not-found"`)
- Passing new controls before fix (2):
  - `a trailing-marker missing-file ERROR naming ./approvals.md is classified as not-found`
  - `a missing-file ERROR with an approval directory component is classified as not-found`
- Test-only commit: `369553b` (`Test mixed approval refusals beside missing-file words`, touching `tests/ask-model-build-evidence.mjs` only, `+90/-0`)

### Source change
- `tools/ask-model.mjs` line 1643 inside `agyRefusal`:
  - Before (branch tip): `: /approval|consent/i.test(text) && !/ENOENT|no such file|not found/i.test(text) ? 'approval-required'`
  - After: `: (/ENOENT|no such file|not found/i.test(text) ? /(?<![\w./\\])(?:approval|consent)(?![\w-]*\.\w)/i : /approval|consent/i).test(text) ? 'approval-required'`
- When no existing missing-file marker (`ENOENT|no such file|not found`) is present, behavior is identical to `main` (`/approval|consent/i`).
- When a missing-file marker is present, `approval-required` is preserved if `approval` or `consent` has any occurrence not glued into a filename (glued = directly preceded by `[\w./\\]`, or running on through `[\w-]*` into `\.\w`); it falls through to `not-found` only when every occurrence is glued.
- All other `agyRefusal` branches, their order, and every byte outside line 1643 remain identical to `main`. All three call sites (`:1674`, `:1709`, `:1772`) continue to share `agyRefusal`.

### GREEN (after production edit, all 7 suites run directly)
- `node tests/ask-model-build-evidence.mjs`: 16 passed, 0 failed (exit 0)
- `node tests/ask-model-build.mjs`: 13 passed, 0 failed (exit 0)
- `node tests/ask-model-build-denials.mjs`: 7 passed, 0 failed (exit 0)
- `node tests/ask-model-build-alias.mjs`: 10 passed, 0 failed (exit 0)
- `node tests/ask-model-allow-command.mjs`: 9 passed, 0 failed (exit 0)
- `node tests/ask-model-agy.mjs`: 88 passed, 0 failed, 1 skipped (off-macOS check) (exit 0)
- `node tests/ask-model.mjs`: 364 passed, 0 failed, 1 skipped (live codex check) (exit 0)

### Terminal refusals
- None. All executed commands matched the session allowlist verbatim.

### Advisor residuals & weak spots (recorded, intentionally out of scope)
- Fail-closed residual (advisor): a missing bare filename `approval` with no extension or slash (e.g., `open approval: no such file or directory`), or a filename with spaces such as `my consent form.txt`, still has a standalone word and remains refused as `approval-required`.
- Fail-open residual (advisor): a genuine approval refusal whose only `approval`/`consent` occurrence is itself glued into a filename beside a missing-file marker (e.g., `blocked by approval.json policy: grep "not found" src`) falls through to `not-found`.
- Relative directory-prefix without leading slash (e.g., `stat approval/notes.md: no such file or directory`) is fail-closed because `approval` is neither preceded by `[\w./\\]` nor followed by `[\w-]*\.\w` (intentionally avoids treating `approval/consent required` as glued).
- Pre-existing/out-of-scope weak spots from initial log remain unchanged: non-not-found tool errors (`EISDIR`, parse errors) naming `approvals.md`/`consent-form.txt`; permission-denied errors naming those files without missing-file markers; and split-update missing-file traces labelling `tool-error` instead of `not-found`.
- Docs note (out of builder edit set, for context pass): `docs/neon-builder.md:57` still states the unconditional approval word rule without noting the glued-filename missing-file carve-out.

Seat fix verification: samefinal16-testbytes on test-onlycommit369553b give12pass/4fail witholdsource; finalsourcepasses16/16 andall7targetedfiles independently. Firste516dc8testbytes remainanunchangedprefix,369553btouchesonlyexistingtestfile. Every productionbyteoutsideapprovalbranch remainsmain-identical. Fixcall282.095seconds,exit0/nativecompletedtrue/servedverifiedfalse, complete/untruncatedtrace/no refusedlabel. TotalNeon2calls,1fixround,0refusals,0replacements; qualificationpending0/5. Bothoriginalf1LOW7(1x7)ands1MED14(2x7)targetcasesnowpass; theonefixcheckmustjudge them andresiduals.

Single fixcheck fix-1795924444714-b3c668 at62b62e2: correctness0findings, Mythossecurityran/no unreadfiles; originals1MEDIUM14/100(2x7) addressed bystandalone-approval regressions. Newsecurityx1LOW7/100(1x7) is an unobserved identifier-form wording case(requires_approval/TOOL_APPROVAL_REQUIRED plusmissingmarker, SUCCESS/nodenied_actions); filed/deferred aftertheonecheck, no morematcher changes. Standalonewording andstructured denied_actions stillrefuse. ContextSonnetmodelUsage matched, code-linecheckPASS; seatcorrecteddocs-table schema/citations beforethecheck andqualifiedfallbackpriority. No source/testchangesafterfixcheck. Allknownhardeninglimits arevisibleinpublicdoc/log. Counts2Neoncalls,1fixround,0refusals,0replacement; qualification0/5 pendingreviewclose. Currentoriginmainverifieddece9cc beforefullgate.
