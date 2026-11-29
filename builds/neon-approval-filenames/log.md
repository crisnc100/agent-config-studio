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
