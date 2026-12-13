# PR 1, round 3: the size limit on the pack path

pr1-brief.md and pr1-round2.md still apply. Your sibling check listed one path as "not handled" that is in
scope: `lib/packs.js` writes the review-gate block into `~/.gemini/GEMINI.md` (the `op.type === 'block'`
branch, around line 1092) with no 24,000-byte check. A file over that size is one agy refuses to load, so
DONE MEANS 4 has to hold on this path too.

## DONE MEANS
- An install or update whose block write would leave a harness's instruction file over its `limitBytes`
  is refused before anything is written, in the plan (so the Packs card and `acs packs` both show it),
  with a message giving both numbers. This is the existing limit check from lib/model-guide.js applied to
  a sibling path, not new logic: use the same `limitBytes` field.
- An uninstall that removes the block is never refused for size.
- Harnesses without `limitBytes` behave exactly as before.

## OWNS
lib/packs.js, tests/packs-install.mjs (and tests/packs-update.mjs if update needs its own case).
The other two "not handled" items (PUT /api/file and lib/audit.js:780) stay out of scope: report only.

## CHECKS
- `node tests/packs-install.mjs`
- `node tests/packs-update.mjs`
- `node tests/model-guide.mjs`
- `node tests/suite-coverage.mjs`

Commit with exactly:
- `git add lib packs tests`
- `git commit -m "Packs refuse a block that would take an instruction file over its size limit"`

STOP if the plan stage cannot see the final file size without a new read path, or if an existing assertion
must change. The sibling check applies once, before the commit.
