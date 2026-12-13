# PR 1, fix round 1: two MEDIUM review findings (review 2026-12-13-17-17-13-ad946a)

pr1-brief.md and its rounds still apply. Fix both findings, add a failing test first for each, then the fix.

## f1 MEDIUM 21/100: a linked instruction file skips agy's size limit
Finding: "If ~/.gemini/GEMINI.md links to ~/.codex/AGENTS.md, selecting Codex applies no harness limit,
although the write also changes GEMINI.md. An in-memory reproduction accepted a 26,426-byte Model guide
proposal and a 25,691-byte pack plan through Codex; selecting agy refused both." Cited:
lib/model-guide.js:383 and lib/packs.js:349.
DONE MEANS: a Model guide proposal, a pack install and a pack update are refused, with both numbers, when
the file they write is the same real file as any harness's instruction file that has a limitBytes, under
the smallest such limit, whichever harness was selected. Without links, behaviour is unchanged.
Suggestion: resolve each built-in harness's instruction file to its real path once per check and take
the smallest limit among those matching the destination's real path. This is the existing limit check
reaching a sibling path, not new logic.

## f2 MEDIUM 21/100: single delete can move a folder holding agy's private files
Finding: "POST /api/delete checks only the selected directory; trashResolved catches history errors for
denied descendants and still moves the directory. An in-memory reproduction reached the authorized
rename for ~/.gemini/config and ~/.gemini, despite direct writes to their private files returning 403."
Cited: lib/roots.js:64; the route is lib/mutate.js:169 `remove` → `trashResolved`.
DONE MEANS: POST /api/delete refuses, with nothing moved, (a) a path that is an editable root or holds
one, and (b) a folder holding any file that is denied or a credential, or is hard-linked. These are the
checks lib/batch-delete.js:84-100 already applies; reuse them (extract a shared function if that is the
clean way), do not write a second copy. Tests: POST /api/delete on ~/.gemini and on ~/.gemini/config
(with mcp_config.json present) returns 4xx and leaves the files in place; the same for ~/.codex holding
auth.json; deleting an ordinary file or folder still works.

## OWNS
lib/model-guide.js, lib/packs.js, lib/harnesses.js, lib/mutate.js, lib/batch-delete.js, and the tests:
tests/model-guide.mjs, tests/packs-install.mjs, tests/packs-update.mjs, tests/batch-delete.mjs, and a
new test file for the single delete route if none fits (add it to tests/SUITE).

## MUST NOT TOUCH
Existing assertions (STOP if one must change). Everything listed out of scope in pr1-brief.md.

## CHECKS
- `node tests/model-guide.mjs`
- `node tests/packs-install.mjs`
- `node tests/packs-update.mjs`
- `node tests/batch-delete.mjs`
- `node tests/single-delete.mjs` (only if you create it under that name; use that exact name)
- `node tests/suite-coverage.mjs`
Routes listen on 127.0.0.1; if your sandbox refuses the port (EPERM), say so and the orchestrator runs it.

Commit with exactly:
- `git add lib tests`
- `git commit -m "Fix: the size limit follows linked instruction files, and single delete refuses folders holding private files"`

STOP for new decision logic beyond reusing the batch checks and the existing limit. The sibling check
applies once, before the commit.
